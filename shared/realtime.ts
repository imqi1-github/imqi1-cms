import type { PublicOwnerStatus } from "#shared/owner";

/** 单个城市（或省级）的在线访客数，按人数降序 */
export interface RealtimeCityCount {
  name: string;
  count: number;
}

/** 聚合后的在线访客：total 是按浏览器去重后的访客数，cities 只保留前几名 */
export interface RealtimeVisitors {
  total: number;
  cities: RealtimeCityCount[];
}

/**
 * 后台在线访客明细（含真实 IP）。
 * 只经 /api/admin/realtime-visitors 下发给登录后的站主，**不进公开 WS 广播**。
 */
export interface RealtimeVisitorDetail {
  /** 访客 ID：浏览器本地生成，同一浏览器多标签共用 */
  visitorId: string;
  /** 真实客户端 IP（经受信代理解析，nginx 侧已用 real_ip 恢复） */
  ip: string;
  /** 归属地城市/省级标签，未知为 null */
  city: string | null;
  /** 该访客当前打开的连接数（多开标签） */
  connections: number;
  /** 首次出现时间戳（ms） */
  firstSeen: number;
  /** 最近活动时间戳（ms） */
  lastSeen: number;
}

/** WS 推送与首帧快照共用的消息体 */
export type RealtimeServerMessage =
  | { type: "snapshot"; owner: PublicOwnerStatus | null; visitors: RealtimeVisitors }
  | { type: "owner"; owner: PublicOwnerStatus | null }
  | { type: "visitors"; visitors: RealtimeVisitors }
  | { type: "pong"; at: number };

export type RealtimeClientMessage = { type: "ping" };

/** 城市列表只展示前几名，完整人数靠 total 表达 */
export const REALTIME_CITY_LIMIT = 3;

/** 「成都x2，北京等 5 人在线」；同城多人时标人数，单城市时去掉「等」 */
export function formatVisitorText(visitors: RealtimeVisitors): string {
  const total = Math.max(0, visitors.total);
  if (total === 0) return "暂无访客在线";
  const cities = visitors.cities.filter(city => city.name);
  const first = cities[0];
  if (!first) return `${total}人在线`;
  // 只有一座城市且人数全对得上时才省略「等」，否则会让人误以为所有人都在这座城市
  if (cities.length === 1 && first.count >= total) return `${first.name}${total}人在线`;
  const labels = cities.map(city => (city.count > 1 ? `${city.name}x${city.count}` : city.name));
  return `${labels.join("，")}等${total}人在线`;
}
