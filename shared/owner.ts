import {
  OWNER_ACTIVITY_SOURCES,
  OWNER_STATES,
  type OwnerActivitySource,
  type OwnerState,
} from "#shared/constants";

/** 公开接口下发的站主状态（不包含设备等内部字段） */
export interface PublicOwnerStatus {
  online: boolean;
  state: OwnerState;
  activity: string;
  activitySource: OwnerActivitySource;
  lastSeenAt: string | null;
  updatedAt: string | null;
}

export interface OwnerHeartbeatData {
  status: PublicOwnerStatus;
}

export function isOwnerState(value: unknown): value is OwnerState {
  return typeof value === "string" && (OWNER_STATES as readonly string[]).includes(value);
}

export function isOwnerActivitySource(value: unknown): value is OwnerActivitySource {
  return typeof value === "string" && (OWNER_ACTIVITY_SOURCES as readonly string[]).includes(value);
}
