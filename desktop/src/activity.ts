import { execFile } from "node:child_process";
import { readFile, readdir, readlink } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { powerMonitor } from "electron";

import { browserHost, cleanBrowserTitle, gameNameFromPath, mapActivity, SENSITIVE_APP } from "./activity-rules";
import { currentMediaTrack, mediaMatchesApp } from "./media";
import type { OwnerState } from "./types";

const execFileAsync = promisify(execFile);

/** 空闲超过 10 分钟视为离开 */
const IDLE_LEAVE_SECONDS = 600;

/** 单条活动上限，服务端 zod 校验同为 80 */
export const ACTIVITY_MAX = 80;

/** 窗口标题最多展示长度（与类别前缀合计不超过服务端上限） */
const WINDOW_TITLE_MAX = 64;

function normalizeTitle(raw: string | null): string {
  if (!raw) return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, WINDOW_TITLE_MAX);
}

interface ForegroundApp {
  name: string | null;
  title: string | null;
  path: string | null;
  url: string | null;
}

async function foregroundAppWindows(): Promise<ForegroundApp> {
  const script = [
    // PowerShell 5.1 默认按系统 ANSI 输出中文，Node 按 UTF-8 解码会变乱码
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;",
    "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; using System.Text; public class Fg { [DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow(); [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid); [DllImport(\"user32.dll\", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count); }';",
    "$h = [Fg]::GetForegroundWindow(); $procId = 0; [void][Fg]::GetWindowThreadProcessId($h, [ref]$procId); $proc = $null; try { $proc = Get-Process -Id $procId } catch { }; $name = ''; $path = ''; if ($proc) { $name = $proc.ProcessName; try { $path = $proc.Path } catch { } }; $sb = New-Object System.Text.StringBuilder 512; [void][Fg]::GetWindowText($h, $sb, 512);",
    // 地址栏只在无障碍树里；限制深度并跳过页面 Document，避免遍历整个网页
    "$url = '';",
    "if ($name -match '^(chrome|msedge|brave|opera|vivaldi|firefox|chromium|arc|360se|qqbrowser)') {",
    "try {",
    "Add-Type -AssemblyName UIAutomationClient;",
    "Add-Type -AssemblyName UIAutomationTypes;",
    "$root = [System.Windows.Automation.AutomationElement]::FromHandle($h);",
    "$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker;",
    "$queue = New-Object System.Collections.Queue;",
    "$queue.Enqueue(@($root, 0));",
    "while ($queue.Count -gt 0 -and -not $url) {",
    "$item = $queue.Dequeue(); $el = $item[0]; $depth = [int]$item[1];",
    "if ($depth -ge 14) { continue }",
    "$child = $walker.GetFirstChild($el);",
    "while ($child) {",
    "try {",
    "$ct = $child.Current.ControlType.ProgrammaticName;",
    "if ($ct -eq 'ControlType.Edit') {",
    "try {",
    "$vp = $child.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern);",
    "$value = $vp.Current.Value;",
    "if ($value -match '^[a-zA-Z][a-zA-Z0-9+.-]*://' -or $value -match '^[a-zA-Z0-9-]+(\\.[a-zA-Z0-9-]+)+(:\\d+)?(/|$)') { $url = $value }",
    "} catch { }",
    "}",
    "if (-not $url -and $ct -ne 'ControlType.Document') { $queue.Enqueue(@($child, ($depth + 1))) }",
    "} catch { }",
    "$child = $walker.GetNextSibling($child)",
    "}",
    "}",
    "} catch { }",
    "}",
    "@{ name = $name; title = $sb.ToString(); path = $path; url = $url } | ConvertTo-Json -Compress",
  ].join(" ");
  const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    timeout: 8_000,
    windowsHide: true,
  });
  try {
    const parsed = JSON.parse(stdout) as { name?: string; title?: string; path?: string; url?: string };
    return {
      name: parsed.name?.trim() || null,
      title: parsed.title?.trim() || null,
      path: parsed.path?.trim() || null,
      url: parsed.url?.trim() || null,
    };
  } catch {
    return { name: null, title: null, path: null, url: null };
  }
}

async function foregroundAppMac(): Promise<ForegroundApp> {
  const script = [
    'tell application "System Events"',
    "set p to first application process whose frontmost is true",
    "set appName to name of p",
    "try",
    "set winTitle to name of front window of p",
    "on error",
    'set winTitle to ""',
    "end try",
    "end tell",
    "return appName & linefeed & winTitle",
  ].join("\n");
  const { stdout } = await execFileAsync("osascript", ["-e", script], { timeout: 8_000 });
  const [name = "", ...rest] = stdout.split("\n");
  return { name: name.trim() || null, title: rest.join(" ").trim() || null, path: null, url: null };
}

async function foregroundAppLinux(): Promise<ForegroundApp> {
  const { stdout: pidOut } = await execFileAsync("xdotool", ["getactivewindow", "getwindowpid"], { timeout: 8_000 });
  const pid = Number(pidOut.trim());
  if (!Number.isInteger(pid) || pid <= 0) return { name: null, title: null, path: null, url: null };
  const [comm, title, execPath] = await Promise.all([
    readFile(`/proc/${pid}/comm`, "utf8").catch(() => ""),
    execFileAsync("xdotool", ["getactivewindow", "getwindowname"], { timeout: 8_000 })
      .then(result => result.stdout)
      .catch(() => ""),
    readlink(`/proc/${pid}/exe`).catch(() => ""),
  ]);
  return {
    name: comm.trim() || null,
    title: title.trim() || null,
    path: execPath.trim() || null,
    url: null,
  };
}

async function foregroundApp(): Promise<ForegroundApp> {
  try {
    if (process.platform === "win32") return await foregroundAppWindows();
    if (process.platform === "darwin") return await foregroundAppMac();
    if (process.platform === "linux") return await foregroundAppLinux();
    return { name: null, title: null, path: null, url: null };
  } catch {
    // 探测失败（权限/命令缺失）不阻塞心跳，退化为「At Desk」
    return { name: null, title: null, path: null, url: null };
  }
}

/** 窗口标题为空时，用 Steam 清单里的游戏名，最后退回安装目录名 */
async function resolveGameName(execPath: string | null): Promise<string | null> {
  if (!execPath) return null;
  const steam = /^(.*?[\\/]steamapps[\\/]common[\\/])([^\\/]+)/i.exec(execPath);
  if (steam?.[1] && steam[2]) {
    const steamappsDir = steam[1].replace(/[\\/]common[\\/]$/i, "");
    try {
      const entries = await readdir(steamappsDir);
      for (const entry of entries) {
        if (!/^appmanifest_\d+\.acf$/i.test(entry)) continue;
        const content = await readFile(join(steamappsDir, entry), "utf8");
        const installDir = /"installdir"\s+"([^"]+)"/i.exec(content)?.[1];
        if (installDir && installDir.toLowerCase() === steam[2].toLowerCase()) {
          const name = /"name"\s+"([^"]+)"/i.exec(content)?.[1];
          if (name) return name.trim();
        }
      }
    } catch {
      // 无权限读取 Steam 目录时退回目录名
    }
  }
  return gameNameFromPath(execPath);
}

async function buildActivity(app: ForegroundApp, showWindowTitle: boolean): Promise<DetectedActivity> {
  const category = mapActivity(app.name, app.title, app.path);
  const title = normalizeTitle(app.title);
  const sensitive = SENSITIVE_APP.test((app.name ?? "").toLowerCase());

  if (!showWindowTitle || sensitive) {
    return { state: "online", activity: category };
  }

  if (category === "Musicing") {
    const track = await currentMediaTrack();
    if (track && mediaMatchesApp(track.app, app.name)) {
      const detail = normalizeTitle([track.title, track.artist].filter(Boolean).join(" - "));
      if (detail) return { state: "online", activity: `Musicing · ${detail}` };
    }
  }

  if (category === "Browsing") {
    const cleaned = title ? cleanBrowserTitle(title) : "";
    const host = browserHost(app.url);
    // 标题后补域名；标题已经包含域名时不重复
    let detail = cleaned;
    if (host && !cleaned.toLowerCase().includes(host)) {
      const budget = ACTIVITY_MAX - "Browsing · ".length - host.length - " - ".length;
      const head = cleaned.length > budget ? cleaned.slice(0, Math.max(0, budget)).trimEnd() : cleaned;
      detail = [head, host].filter(Boolean).join(" - ");
    }
    return { state: "online", activity: detail ? `Browsing · ${detail}` : category };
  }

  if (category === "Gaming") {
    const detail = title || (await resolveGameName(app.path)) || "";
    return { state: "online", activity: detail ? `Gaming · ${detail}` : category };
  }

  return { state: "online", activity: title ? `${category} · ${title}` : category };
}

export interface DetectedActivity {
  state: OwnerState;
  activity: string;
}

export async function detectActivity(showWindowTitle = true): Promise<DetectedActivity> {
  if (powerMonitor.getSystemIdleTime() >= IDLE_LEAVE_SECONDS) {
    return { state: "away", activity: "Away" };
  }
  return buildActivity(await foregroundApp(), showWindowTitle);
}
