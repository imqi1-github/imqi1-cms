import {
  OWNER_ONLINE_TTL_MS,
  type OwnerActivitySource,
  type OwnerState,
} from "#shared/constants";
import type { PublicOwnerStatus } from "#shared/owner";

export interface OwnerStatusRow {
  state: OwnerState;
  activity: string;
  activitySource: OwnerActivitySource;
  lastSeen: Date;
  updatedAt: Date;
}

export interface UpdateOwnerStatusInput {
  state?: OwnerState;
  activity?: string;
  activitySource?: OwnerActivitySource;
}

export interface OwnerHeartbeatMeta {
  /** 缺省按旧版客户端共用一个 session */
  sessionId?: string;
  deviceName?: string;
  /** 首次启动或「以我为准」时为 true，无条件接管上报权 */
  claim?: boolean;
}

export type UpdateOwnerStatusResult =
  | { accepted: true, row: OwnerStatusRow }
  | { accepted: false, ownerDeviceName: string };

const LEGACY_SESSION_ID = "legacy";

// 进程内存存储：不碰数据库，服务重启后回到离线，托盘 15s 内会重新心跳补上
let current: OwnerStatusRow = {
  state: "offline",
  activity: "",
  activitySource: "auto",
  lastSeen: new Date(0),
  updatedAt: new Date(0),
};

// 只有持有当前 session 的设备才能写状态；换主靠 claim（启动 / 以我为准）
let activeSessionId: string | null = null;
let activeDeviceName = "";

export function toPublicOwnerStatus(row: OwnerStatusRow, now = Date.now()): PublicOwnerStatus {
  const fresh = row.lastSeen.getTime() > 0 && now - row.lastSeen.getTime() <= OWNER_ONLINE_TTL_MS;
  const visible = row.state !== "invisible" && row.state !== "offline";
  const online = fresh && visible;
  const fallbackActivity = row.state === "away" ? "Away" : row.state === "busy" ? "Busy" : "";
  return {
    online,
    state: online ? row.state : "offline",
    activity: online ? row.activity || fallbackActivity : "",
    activitySource: row.activitySource,
    lastSeenAt: row.lastSeen.getTime() > 0 ? row.lastSeen.toISOString() : null,
    updatedAt: row.updatedAt.getTime() > 0 ? row.updatedAt.toISOString() : null,
  };
}

export async function getPublicOwnerStatus(now = Date.now()): Promise<PublicOwnerStatus> {
  return toPublicOwnerStatus(current, now);
}

/** 心跳与后台保存共用：总是刷新 last_seen，只覆盖显式传入的字段；非当前 session 拒绝写入 */
export async function updateOwnerStatus(
  input: UpdateOwnerStatusInput,
  meta: OwnerHeartbeatMeta = {},
): Promise<UpdateOwnerStatusResult> {
  const sessionId = meta.sessionId ?? LEGACY_SESSION_ID;
  if (activeSessionId === null || meta.claim) {
    activeSessionId = sessionId;
    activeDeviceName = meta.deviceName ?? "";
  } else if (sessionId !== activeSessionId) {
    return { accepted: false, ownerDeviceName: activeDeviceName };
  }

  const now = new Date();
  current = {
    state: input.state ?? current.state,
    activity: input.activity !== undefined ? input.activity : current.activity,
    activitySource: input.activitySource ?? current.activitySource,
    lastSeen: now,
    updatedAt: now,
  };
  return { accepted: true, row: current };
}
