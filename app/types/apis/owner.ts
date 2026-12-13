import type { PublicOwnerStatus } from "#shared/owner";

/** GET /api/owner/status（未配置 OWNER_AGENT_TOKEN 时 data 为 null，前台只显示在线访客） */
export interface OwnerStatusResponse {
  success: true;
  data: PublicOwnerStatus | null;
}
