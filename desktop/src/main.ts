import { execFileSync } from "node:child_process";
import { hostname } from "node:os";
import { join } from "node:path";

import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  powerMonitor,
  Tray,
  type MenuItemConstructorOptions,
} from "electron";

import { ACTIVITY_MAX, detectActivity } from "./activity";
import { AgentApi, AgentApiError, type HeartbeatBody } from "./api";
import {
  loadConfig,
  normalizeIdleMinutes,
  normalizeServerUrl,
  readToken,
  saveConfig,
  writeToken,
  type StoredConfig,
} from "./config";
import { createTrayIcon } from "./icon";
import {
  OWNER_ACTIVITY_PRESETS,
  OWNER_STATES,
  OWNER_STATE_LABELS,
  type OwnerState,
  type PublicOwnerStatus,
  type RendererState,
} from "./types";

const HEARTBEAT_MS = 15_000;
const AUTOSTART_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const AUTOSTART_APPROVED_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";
const AUTOSTART_NAME = "com.imqi1.owner-tray";
const AUTOSTART_ARG = "--hidden";

let tray: Tray | null = null;
let panel: BrowserWindow | null = null;
let config: StoredConfig;
let quitting = false;
let heartbeatTimer: NodeJS.Timeout | null = null;
let heartbeatInFlight = false;
let lastStatus: PublicOwnerStatus | null = null;
let connection: RendererState["connection"] = "unconfigured";
let lastError: string | null = null;
let pendingTab: "status" | "settings" | null = null;
/** 本次启动的第一拍心跳无条件接管服务端 session */
let pendingClaim = true;
/** 被另一台设备接管后停发心跳，等待「以我为准」 */
let superseded = false;
/** 自动模式空闲超阈值，暂停心跳，由服务端 TTL 判定离线 */
let idlePaused = false;

function isOwnerState(value: unknown): value is OwnerState {
  return typeof value === "string" && (OWNER_STATES as readonly string[]).includes(value);
}

function statusLabel(status: PublicOwnerStatus | null): string {
  if (!status?.online) return "离线";
  const base = OWNER_STATE_LABELS[status.state];
  return status.activity ? `${base} · ${status.activity}` : base;
}

function headerLabel(): string {
  if (superseded) return "已被另一台设备接管";
  if (idlePaused) return "空闲中（已暂停心跳）";
  return statusLabel(lastStatus);
}

// ============ 窗口 ============

function createPanel(): void {
  panel = new BrowserWindow({
    width: 440,
    height: 640,
    show: false,
    resizable: true,
    minimizable: false,
    maximizable: false,
    title: "imqi1 桌面助手",
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  void panel.loadFile(join(__dirname, "../src/renderer/index.html"));

  panel.on("close", event => {
    if (!quitting) {
      event.preventDefault();
      panel?.hide();
    }
  });

  panel.webContents.on("did-finish-load", () => {
    pushState();
    if (pendingTab) {
      panel?.webContents.send("agent:navigate", pendingTab);
      pendingTab = null;
    }
  });
}

function showPanel(tab?: "status" | "settings"): void {
  if (!panel || panel.isDestroyed()) createPanel();
  if (tab) pendingTab = tab;
  panel?.show();
  panel?.focus();
  if (pendingTab && panel && !panel.webContents.isLoading()) {
    panel.webContents.send("agent:navigate", pendingTab);
    pendingTab = null;
  }
}

function pushState(): void {
  if (panel && !panel.isDestroyed()) {
    panel.webContents.send("agent:update", toRendererState());
  }
}

function toRendererState(): RendererState {
  return {
    serverUrl: config.serverUrl,
    autoStart: getAutoStart(),
    showWindowTitle: config.showWindowTitle,
    manual: config.manual,
    manualState: config.manualState,
    manualActivity: config.manualActivity,
    status: lastStatus,
    connection,
    error: lastError,
    idleMinutes: config.idleMinutes,
    idlePaused,
    packaged: app.isPackaged,
  };
}

// ============ 托盘 ============

function statusMenuItems(): MenuItemConstructorOptions[] {
  return [
    {
      label: "自动识别",
      type: "radio",
      checked: !config.manual,
      click: () => void setManual(false),
    },
    { type: "separator" },
    ...OWNER_STATES.map(state => ({
      label: OWNER_STATE_LABELS[state],
      type: "radio" as const,
      checked: config.manual && config.manualState === state,
      click: () => void setStatus(state, config.manualActivity, true),
    })),
  ];
}

function manualActivityParts(): string[] {
  return config.manualActivity
    .split(" + ")
    .map(part => part.trim())
    .filter(Boolean);
}

function toggleActivity(activity: string): void {
  const parts = manualActivityParts();
  const index = parts.indexOf(activity);
  if (index >= 0) parts.splice(index, 1);
  else parts.push(activity);
  void setStatus(config.manualState, parts.join(" + "), true);
}

function activityMenuItems(): MenuItemConstructorOptions[] {
  return [
    { label: "自定义…", click: () => showPanel("status") },
    { type: "separator" },
    ...OWNER_ACTIVITY_PRESETS.map(activity => ({
      label: activity,
      type: "checkbox" as const,
      checked: config.manual && manualActivityParts().includes(activity),
      click: () => toggleActivity(activity),
    })),
  ];
}

function buildTrayMenu(): void {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: `imqi1 桌面助手 · ${headerLabel()}`, enabled: false },
    { type: "separator" },
    { label: "以我为准（本机接管上报）", click: () => void takeControl() },
    { type: "separator" },
    { label: "状态", submenu: statusMenuItems() },
    { label: "在做什么", submenu: activityMenuItems() },
    { type: "separator" },
    {
      label: "显示详细活动",
      type: "checkbox",
      checked: config.showWindowTitle,
      click: item => {
        config.showWindowTitle = item.checked;
        saveConfig(config);
        updateTray();
        void performHeartbeat();
      },
    },
    {
      label: "开机自启",
      type: "checkbox",
      checked: getAutoStart(),
      click: item => applyAutoStart(item.checked),
    },
    { label: "设置…", click: () => showPanel("settings") },
    { type: "separator" },
    { label: "退出", click: () => void quitApp() },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(
    `imqi1 桌面助手 · ${
      superseded
        ? "已被接管"
        : connection === "ok"
          ? headerLabel()
          : connection === "unconfigured"
            ? "未配置令牌"
            : "连接异常"
    }`,
  );
}

/** 托盘徽标跟随网站最终展示的状态；未连通/隐身/离线都回落为对应灰标 */
function currentTrayState(): OwnerState {
  if (connection !== "ok" || !lastStatus) return "offline";
  if (lastStatus.state === "invisible") return "invisible";
  return lastStatus.online ? lastStatus.state : "offline";
}

function updateTray(): void {
  tray?.setImage(createTrayIcon(currentTrayState()));
  buildTrayMenu();
}

// ============ 状态与心跳 ============

async function setManual(manual: boolean): Promise<void> {
  config.manual = manual;
  saveConfig(config);
  updateTray();
  await performHeartbeat();
}

async function setStatus(state: OwnerState, activity: string, manual: boolean): Promise<void> {
  config.manual = manual;
  config.manualState = state;
  config.manualActivity = activity.slice(0, ACTIVITY_MAX);
  saveConfig(config);
  updateTray();
  await performHeartbeat();
}

async function takeControl(): Promise<void> {
  superseded = false;
  pendingClaim = true;
  lastError = null;
  await performHeartbeat();
  updateTray();
  pushState();
}

async function performHeartbeat(): Promise<void> {
  if (heartbeatInFlight || superseded) return;
  heartbeatInFlight = true;

  try {
    const token = readToken(config);
    if (!token) {
      connection = "unconfigured";
      lastError = "尚未配置设备令牌";
      lastStatus = null;
      updateTray();
      pushState();
      return;
    }

    // 自动模式空闲超阈值就停发心跳，服务端 TTL 到期直接判离线（手动状态不受空闲影响）
    const idle = !config.manual && powerMonitor.getSystemIdleTime() >= config.idleMinutes * 60;
    if (idle) {
      if (!idlePaused) {
        idlePaused = true;
        updateTray();
        pushState();
      }
      return;
    }
    idlePaused = false;

    const detected = config.manual
      ? { state: config.manualState, activity: config.manualActivity }
      : await detectActivity(config.showWindowTitle);

    const body: HeartbeatBody = {
      state: detected.state,
      activity: detected.activity.slice(0, ACTIVITY_MAX),
      activitySource: config.manual ? "manual" : "auto",
      sessionId: config.sessionId,
      deviceName: hostname(),
      claim: pendingClaim,
    };

    const api = new AgentApi(config.serverUrl, token);
    const data = await api.heartbeat(body);
    pendingClaim = false;

    connection = "ok";
    lastError = null;
    lastStatus = data.status;

    // 后台把状态改成「手动」时，助手主动采纳，避免下一次自动心跳把它覆盖掉
    if (!config.manual && data.status.online && data.status.activitySource === "manual") {
      config.manual = true;
      config.manualState = data.status.state;
      config.manualActivity = data.status.activity;
    }

    saveConfig(config);
  } catch (error) {
    if (error instanceof AgentApiError && error.statusCode === 409) {
      superseded = true;
      connection = "superseded";
      lastError = error.message;
      lastStatus = null;
    } else {
      connection = "error";
      if (error instanceof AgentApiError) {
        lastError = error.statusCode === 401 ? "设备令牌无效或已撤销" : error.message;
      } else {
        lastError = error instanceof Error ? error.message : "心跳失败";
      }
    }
  } finally {
    heartbeatInFlight = false;
    updateTray();
    pushState();
  }
}

function startHeartbeat(): void {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  void performHeartbeat();
  heartbeatTimer = setInterval(() => void performHeartbeat(), HEARTBEAT_MS);
}

// ============ 开机自启 ============

function readRegistry(args: string[]): string | null {
  try {
    return execFileSync("reg.exe", args, { encoding: "latin1", windowsHide: true, timeout: 5000 });
  } catch {
    return null;
  }
}

function hasScheduledTask(): boolean {
  try {
    execFileSync("schtasks.exe", ["/query", "/tn", AUTOSTART_NAME], {
      encoding: "latin1",
      windowsHide: true,
      timeout: 5000,
    });
    return true;
  } catch {
    return false;
  }
}

function psLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function runElevatedPowerShell(script: string): boolean {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const command = `try { $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-EncodedCommand','${encoded}' -PassThru -Wait; exit $p.ExitCode } catch { exit 1 }`;
  try {
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", command], {
      encoding: "latin1",
      windowsHide: true,
      timeout: 60_000,
    });
    return true;
  } catch (error) {
    console.error("[auto-start] 计划任务设置失败", error);
    return false;
  }
}

// 计划任务在登录后立即触发；Explorer 的 Run 项会延迟几十秒才拉起
function setScheduledTask(enabled: boolean): boolean {
  if (enabled === hasScheduledTask()) return true;
  const script = enabled
    ? `
$ErrorActionPreference = 'Stop'
try {
  $user = "$env:USERDOMAIN\\$env:USERNAME"
  $action = New-ScheduledTaskAction -Execute ${psLiteral(process.execPath)} -Argument '--hidden'
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName ${psLiteral(AUTOSTART_NAME)} -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  exit 0
} catch { exit 1 }
`
    : `
try {
  Unregister-ScheduledTask -TaskName ${psLiteral(AUTOSTART_NAME)} -Confirm:$false -ErrorAction SilentlyContinue
  exit 0
} catch { exit 1 }
`;
  return runElevatedPowerShell(script);
}

function removeLegacyRunEntry(): void {
  readRegistry(["delete", AUTOSTART_KEY, "/v", AUTOSTART_NAME, "/f"]);
  readRegistry(["delete", AUTOSTART_APPROVED_KEY, "/v", AUTOSTART_NAME, "/f"]);
}

function getAutoStart(): boolean {
  if (process.platform !== "win32") {
    try {
      return app.getLoginItemSettings().openAtLogin;
    } catch {
      return config.autoStart;
    }
  }
  if (hasScheduledTask()) return true;
  if (!readRegistry(["query", AUTOSTART_KEY, "/v", AUTOSTART_NAME])) return false;
  // 任务管理器的停用标记存在时，Run 值还在但开机不会启动
  const approved = readRegistry(["query", AUTOSTART_APPROVED_KEY, "/v", AUTOSTART_NAME]);
  const firstByte = approved ? /REG_BINARY\s+([0-9a-f]{2})/i.exec(approved)?.[1] : null;
  return !firstByte || Number.parseInt(firstByte, 16) === 0x02;
}

function applyAutoStart(enabled: boolean): boolean {
  try {
    if (process.platform !== "win32") {
      app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: enabled });
    } else if (enabled) {
      if (!setScheduledTask(true)) {
        updateTray();
        return false;
      }
      removeLegacyRunEntry();
    } else {
      if (!setScheduledTask(false)) {
        updateTray();
        return false;
      }
      removeLegacyRunEntry();
    }
    config.autoStart = enabled;
    saveConfig(config);
  } catch (error) {
    console.error("[auto-start] 设置失败", error);
    updateTray();
    return false;
  }
  updateTray();
  return true;
}

// ============ 退出 ============

async function quitApp(): Promise<void> {
  if (quitting) return;
  quitting = true;
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  try {
    const token = readToken(config);
    if (token && !superseded) {
      const api = new AgentApi(config.serverUrl, token);
      await api.heartbeat({
        state: "offline",
        activity: "",
        activitySource: config.manual ? "manual" : "auto",
        sessionId: config.sessionId,
        deviceName: hostname(),
      });
    }
  } catch {
    // 退出时的离线上报尽力而为
  }
  app.quit();
}

// ============ IPC ============

function registerIpc(): void {
  ipcMain.handle("agent:get-state", () => toRendererState());

  ipcMain.handle("agent:set-status", async (_event, payload: unknown) => {
    const record = (payload ?? {}) as Record<string, unknown>;
    const state = record.state;
    if (!isOwnerState(state)) throw new Error("无效的状态");
    const activity = typeof record.activity === "string" ? record.activity.slice(0, ACTIVITY_MAX) : "";
    await setStatus(state, activity, record.manual !== false);
    return toRendererState();
  });

  ipcMain.handle("agent:save-settings", async (_event, payload: unknown) => {
    const record = (payload ?? {}) as Record<string, unknown>;
    if (typeof record.serverUrl === "string") {
      const normalized = normalizeServerUrl(record.serverUrl);
      try {
        const url = new URL(normalized);
        if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("协议不支持");
        config.serverUrl = normalized;
      } catch {
        throw new Error("服务器地址不合法");
      }
    }
    if (typeof record.token === "string" && record.token.trim()) {
      writeToken(config, record.token);
    }
    if (typeof record.showWindowTitle === "boolean") config.showWindowTitle = record.showWindowTitle;
    if (record.idleMinutes !== undefined) config.idleMinutes = normalizeIdleMinutes(record.idleMinutes);
    saveConfig(config);
    if (typeof record.autoStart === "boolean") applyAutoStart(record.autoStart);
    updateTray();
    await performHeartbeat();
    return toRendererState();
  });

  ipcMain.handle("agent:test-connection", async () => {
    try {
      const token = readToken(config);
      if (!token) return { ok: false, error: "尚未配置设备令牌" };
      const detected = config.manual
        ? { state: config.manualState, activity: config.manualActivity }
        : await detectActivity(config.showWindowTitle);
      await new AgentApi(config.serverUrl, token).heartbeat({
        state: detected.state,
        activity: detected.activity.slice(0, ACTIVITY_MAX),
        activitySource: config.manual ? "manual" : "auto",
        sessionId: config.sessionId,
        deviceName: hostname(),
      });
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "连接失败" };
    }
  });

  ipcMain.handle("agent:take-control", async () => {
    await takeControl();
    return toRendererState();
  });

  ipcMain.handle("agent:hide", () => panel?.hide());
  ipcMain.handle("agent:quit", () => void quitApp());
}

// ============ 启动 ============

if (process.platform === "win32") {
  // 通知中心按 AppUserModelID 归组，缺省时部分系统不展示通知
  app.setAppUserModelId("com.imqi1.owner-tray");
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => showPanel());

  app.on("before-quit", () => {
    quitting = true;
  });

  app.on("window-all-closed", () => {
    // 托盘常驻：窗口全部关闭也不退出
  });

  void app.whenReady().then(() => {
    config = loadConfig();
    saveConfig(config);
    Menu.setApplicationMenu(null);
    registerIpc();

    tray = new Tray(createTrayIcon(currentTrayState()));
    tray.on("click", () => showPanel());
    createPanel();
    updateTray();

    if (config.autoStart) {
      if (process.platform !== "win32") {
        applyAutoStart(true);
      } else if (!hasScheduledTask() && !process.argv.includes(AUTOSTART_ARG)) {
        // 升级后首次手动启动时迁移到计划任务；自动拉起时不弹 UAC
        applyAutoStart(true);
      }
    }
    startHeartbeat();

    // 首次运行没有令牌：把设置页顶上来，之后保持静默
    if (!readToken(config)) {
      showPanel("settings");
    }
  });
}
