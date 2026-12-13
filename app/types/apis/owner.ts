import type { OwnerActivitySource, OwnerState } from "#shared/constants";
import type { PublicOwnerStatus } from "#shared/owner";

/** GET /api/owner/status（未配置 OWNER_AGENT_TOKEN 时 data 为 null，前台不显示胶囊） */
export interface OwnerStatusResponse {
  success: true;
  data: PublicOwnerStatus | null;
}

/** GET /api/admin/owner/status */
export interface OwnerAdminStatusResponse {
  status: PublicOwnerStatus;
  /** 服务端是否已配置 OWNER_AGENT_TOKEN */
  agentTokenConfigured: boolean;
}

export interface OwnerAdminStatusUpdateBody {
  csrfToken: string;
  state?: OwnerState;
  activity?: string;
  activitySource?: OwnerActivitySource;
}

export interface OwnerAdminStatusUpdateResponse {
  success: true;
  status: PublicOwnerStatus;
}
