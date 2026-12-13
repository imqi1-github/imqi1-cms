import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface MediaTrack {
  /** 播放器在系统中的 AppUserModelId */
  app: string;
  title: string;
  artist: string;
}

/** Playing 状态；Opened/Paused/Stopped 都不展示歌曲，避免把上次的播放记录当正在听 */
const PLAYBACK_STATUS_PLAYING = 4;

/**
 * 读取 Windows 当前媒体会话（SMTC）。
 * 只在识别到音乐类活动时调用；非 Windows 返回 null，退回窗口标题。
 */
export async function currentMediaTrack(): Promise<MediaTrack | null> {
  if (process.platform !== "win32") return null;
  const script = [
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;",
    "Add-Type -AssemblyName System.Runtime.WindowsRuntime;",
    "$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0];",
    "function Await($t, $type) { $task = $asTask.MakeGenericMethod($type).Invoke($null, @($t)); $task.Wait(-1) | Out-Null; $task.Result };",
    "$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime];",
    "$manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]);",
    "$session = $manager.GetCurrentSession(); if ($null -eq $session) { exit 0 };",
    "$props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]);",
    "$info = $session.GetPlaybackInfo();",
    "@{ status = [int]$info.PlaybackStatus; title = $props.Title; artist = $props.Artist; app = $session.SourceAppUserModelId } | ConvertTo-Json -Compress",
  ].join(" ");

  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { timeout: 6_000, windowsHide: true },
    );
    const start = stdout.indexOf("{");
    if (start < 0) return null;
    const parsed = JSON.parse(stdout.slice(start)) as {
      status?: number;
      title?: string;
      artist?: string;
      app?: string;
    };
    if (parsed.status !== PLAYBACK_STATUS_PLAYING) return null;
    const title = parsed.title?.replace(/\s+/g, " ").trim();
    if (!title) return null;
    return {
      app: parsed.app?.trim() ?? "",
      title,
      artist: parsed.artist?.replace(/\s+/g, " ").trim() ?? "",
    };
  } catch {
    // SMTC 不可用（旧系统/未授权）时静默退回窗口标题
    return null;
  }
}

/** 媒体会话是否属于当前前台应用，避免前台 QQ 音乐却展示后台 Spotify 的歌 */
export function mediaMatchesApp(appId: string, processName: string | null): boolean {
  if (!appId || !processName) return false;
  const app = appId.toLowerCase();
  const process = processName.toLowerCase().replace(/\.exe$/, "");
  return app.includes(process) || process.includes(app);
}
