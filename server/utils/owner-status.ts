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

// 进程内存存储：不碰数据库，服务重启后回到离线，托盘 15s 内会重新心跳补上
let current: OwnerStatusRow = {
  state: "offline",
  activity: "",
  activitySource: "auto",
  lastSeen: new Date(0),
  updatedAt: new Date(0),
};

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

/** 心跳与后台保存共用：总是刷新 last_seen，只覆盖显式传入的字段 */
export async function updateOwnerStatus(input: UpdateOwnerStatusInput): Promise<OwnerStatusRow> {
  const now = new Date();
  current = {
    state: input.state ?? current.state,
    activity: input.activity !== undefined ? input.activity : current.activity,
    activitySource: input.activitySource ?? current.activitySource,
    lastSeen: now,
    updatedAt: now,
  };
  return current;
}
