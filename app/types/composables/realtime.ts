import type { PublicOwnerStatus } from "#shared/owner";
import type { RealtimeVisitors } from "#shared/realtime";

/** WebSocket 客户端把服务端消息写回 Nuxt 共享状态 */
export interface RealtimeSink {
  setOwner(value: PublicOwnerStatus | null): void;
  setVisitors(value: RealtimeVisitors | null): void;
  setConnected(value: boolean): void;
}
