import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { app, safeStorage } from "electron";

import { OWNER_STATES, type OwnerState } from "./types";

export const DEFAULT_SERVER_URL = "https://imqi1.com";
export const IDLE_MINUTES_DEFAULT = 10;
export const IDLE_MINUTES_MIN = 1;
export const IDLE_MINUTES_MAX = 120;

export function normalizeIdleMinutes(value: unknown): number {
  const n = typeof value === "number" ? Math.round(value) : Number(value);
  if (!Number.isFinite(n)) return IDLE_MINUTES_DEFAULT;
  return Math.min(IDLE_MINUTES_MAX, Math.max(IDLE_MINUTES_MIN, n));
}

export interface StoredConfig {
  serverUrl: string;
  /** 每台设备一个，服务端据此判定当前上报主设备 */
  sessionId: string;
  idleMinutes: number;
  tokenEncrypted: string | null;
  tokenPlain: string | null;
  manual: boolean;
  manualState: OwnerState;
  manualActivity: string;
  autoStart: boolean;
  /** 自动识别时把前台窗口标题附在活动后（详细版）；默认开启 */
  showWindowTitle: boolean;
}

function defaults(): StoredConfig {
  return {
    serverUrl: DEFAULT_SERVER_URL,
    sessionId: randomUUID(),
    idleMinutes: IDLE_MINUTES_DEFAULT,
    tokenEncrypted: null,
    tokenPlain: null,
    manual: false,
    manualState: "online",
    manualActivity: "",
    autoStart: false,
    showWindowTitle: true,
  };
}

function configPath(): string {
  return join(app.getPath("userData"), "config.json");
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_SERVER_URL;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function loadConfig(): StoredConfig {
  const base = defaults();
  try {
    if (!existsSync(configPath())) return base;
    const raw = JSON.parse(readFileSync(configPath(), "utf8")) as Partial<StoredConfig>;
    const state = OWNER_STATES.includes(raw.manualState as OwnerState)
      ? (raw.manualState as OwnerState)
      : base.manualState;
    return {
      ...base,
      ...raw,
      serverUrl: normalizeServerUrl(raw.serverUrl ?? base.serverUrl),
      sessionId: typeof raw.sessionId === "string" && raw.sessionId.trim() ? raw.sessionId : base.sessionId,
      idleMinutes: normalizeIdleMinutes(raw.idleMinutes ?? base.idleMinutes),
      manualState: state,
    };
  } catch (error) {
    console.error("[config] 读取失败，使用默认值", error);
    return base;
  }
}

export function saveConfig(config: StoredConfig): void {
  try {
    const file = configPath();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(config, null, 2), { mode: 0o600 });
  } catch (error) {
    console.error("[config] 写入失败", error);
  }
}

/** 令牌优先用系统钥匙串加密；不可用时退回明文并提示 */
export function readToken(config: StoredConfig): string {
  if (config.tokenEncrypted) {
    try {
      return safeStorage.decryptString(Buffer.from(config.tokenEncrypted, "base64"));
    } catch (error) {
      console.error("[config] 令牌解密失败", error);
    }
  }
  return config.tokenPlain ?? "";
}

export function writeToken(config: StoredConfig, token: string): void {
  const trimmed = token.trim();
  if (!trimmed) {
    config.tokenEncrypted = null;
    config.tokenPlain = null;
    return;
  }
  if (safeStorage.isEncryptionAvailable()) {
    config.tokenEncrypted = safeStorage.encryptString(trimmed).toString("base64");
    config.tokenPlain = null;
  } else {
    config.tokenEncrypted = null;
    config.tokenPlain = trimmed;
  }
}
