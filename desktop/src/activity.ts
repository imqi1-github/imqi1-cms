import { execFile } from "node:child_process";
import { readFile, readdir, readlink } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { powerMonitor } from "electron";

import { cleanBrowserTitle, gameNameFromPath, mapActivity, SENSITIVE_APP } from "./activity-rules";
import { currentMediaTrack, mediaMatchesApp } from "./media";
import type { OwnerState } from "./types";

const execFileAsync = promisify(execFile);

/** 空闲超过 10 分钟视为离开 */
const IDLE_LEAVE_SECONDS = 600;

/** 窗口标题最多展示长度（与类别前缀合计不超过服务端 80 上限） */
const WINDOW_TITLE_MAX = 64;

function normalizeTitle(raw: string | null): string {
  if (!raw) return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, WINDOW_TITLE_MAX);
}

interface ForegroundApp {
  name: string | null;
  title: string | null;
  path: string | null;
}

async function foregroundAppWindows(): Promise<ForegroundApp> {
  const script = [
    // PowerShell 5.1 默认按系统 ANSI 输出中文，Node 按 UTF-8 解码会变乱码
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;",
    "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; using System.Text; public class Fg { [DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow(); [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid); [DllImport(\"user32.dll\", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count); }';",
    "$h = [Fg]::GetForegroundWindow(); $procId = 0; [void][Fg]::GetWindowThreadProcessId($h, [ref]$procId); $proc = $null; try { $proc = Get-Process -Id $procId } catch { }; $name = ''; $path = ''; if ($proc) { $name = $proc.ProcessName; try { $path = $proc.Path } catch { } }; $sb = New-Object System.Text.StringBuilder 512; [void][Fg]::GetWindowText($h, $sb, 512); @{ name = $name; title = $sb.ToString(); path = $path } | ConvertTo-Json -Compress",
  ].join(" ");
  const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    timeout: 8_000,
    windowsHide: true,
  });
  try {
    const parsed = JSON.parse(stdout) as { name?: string; title?: string; path?: string };
    return {
      name: parsed.name?.trim() || null,
      title: parsed.title?.trim() || null,
      path: parsed.path?.trim() || null,
    };
  } catch {
    return { name: null, title: null, path: null };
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
  return { name: name.trim() || null, title: rest.join(" ").trim() || null, path: null };
}

async function foregroundAppLinux(): Promise<ForegroundApp> {
  const { stdout: pidOut } = await execFileAsync("xdotool", ["getactivewindow", "getwindowpid"], { timeout: 8_000 });
  const pid = Number(pidOut.trim());
  if (!Number.isInteger(pid) || pid <= 0) return { name: null, title: null, path: null };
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
  };
}

async function foregroundApp(): Promise<ForegroundApp> {
  try {
    if (process.platform === "win32") return await foregroundAppWindows();
    if (process.platform === "darwin") return await foregroundAppMac();
    if (process.platform === "linux") return await foregroundAppLinux();
    return { name: null, title: null, path: null };
  } catch {
    // 探测失败（权限/命令缺失）不阻塞心跳，退化为「At Desk」
    return { name: null, title: null, path: null };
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
    const detail = title ? cleanBrowserTitle(title) : "";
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
