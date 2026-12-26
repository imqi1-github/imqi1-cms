export type OwnerState = "online" | "busy" | "away" | "invisible" | "offline";
export type OwnerActivitySource = "auto" | "manual";

export const OWNER_STATES: readonly OwnerState[] = ["online", "busy", "away", "invisible", "offline"];
export const OWNER_STATE_LABELS: Record<OwnerState, string> = {
  online: "在线",
  busy: "忙碌",
  away: "离开",
  invisible: "隐身",
  offline: "离线",
};
export const OWNER_ACTIVITY_PRESETS = [
  "Coding",
  "Writing",
  "Editing",
  "Musicing",
  "Chatting",
  "Browsing",
  "Watching",
  "Gaming",
  "Resting",
];

export interface PublicOwnerStatus {
  online: boolean;
  state: OwnerState;
  activity: string;
  activitySource: OwnerActivitySource;
  lastSeenAt: string | null;
  updatedAt: string | null;
}

export interface HeartbeatData {
  status: PublicOwnerStatus;
}

export interface HeartbeatResponse {
  success: true;
  data: HeartbeatData;
}

export interface RendererState {
  serverUrl: string;
  autoStart: boolean;
  showWindowTitle: boolean;
  manual: boolean;
  manualState: OwnerState;
  manualActivity: string;
  status: PublicOwnerStatus | null;
  connection: "ok" | "error" | "unconfigured" | "superseded";
  error: string | null;
  idleMinutes: number;
  idlePaused: boolean;
  packaged: boolean;
}
