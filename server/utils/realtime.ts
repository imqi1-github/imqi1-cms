import { REALTIME_CITY_LIMIT, type RealtimeCityCount, type RealtimeVisitorDetail, type RealtimeVisitors } from "#shared/realtime";
import type { PublicOwnerStatus } from "#shared/owner";
import { ownerAgentTokenConfigured } from "#server/utils/owner-auth";
import { getPublicOwnerStatus } from "#server/utils/owner-status";
import { resolveCity } from "#server/utils/ip-location";

/** 只依赖 peer 的发送/关闭能力，便于测试注入假 peer */
export interface RealtimePeerLike {
  id: string;
  send(data: string): unknown;
  close(code?: number, reason?: string): void;
}

interface VisitorRecord {
  city: string | null;
  /** 真实客户端 IP：仅供后台明细，公开广播不输出 */
  ip: string;
  peers: Set<string>;
  firstSeen: number;
  lastSeen: number;
  /** 最后一个连接断开的时间；null = 当前在线。宽限期内重连沿用原 firstSeen */
  disconnectedAt: number | null;
}

interface PeerRecord {
  peer: RealtimePeerLike;
  visitorId: string;
  lastActivity: number;
}

interface RealtimeState {
  peers: Map<string, PeerRecord>;
  visitors: Map<string, VisitorRecord>;
  joinLimits: Map<string, { count: number; resetAt: number }>;
  broadcastTimer: ReturnType<typeof setTimeout> | null;
  ownerTimer: ReturnType<typeof setInterval> | null;
  sweepTimer: ReturnType<typeof setInterval> | null;
  lastVisitorsJson: string;
  lastOwnerJson: string;
}

// 全局单例：Nitro dev 热重载会重建模块，状态挂在 globalThis 才不会被清空
const globalState = globalThis as unknown as { __imqi1RealtimeState?: RealtimeState };

function createState(): RealtimeState {
  return {
    peers: new Map(),
    visitors: new Map(),
    joinLimits: new Map(),
    broadcastTimer: null,
    ownerTimer: null,
    sweepTimer: null,
    lastVisitorsJson: "",
    lastOwnerJson: "",
  };
}

function state(): RealtimeState {
  return (globalState.__imqi1RealtimeState ??= createState());
}

const MAX_PEERS = 20_000;
const JOIN_LIMIT_PER_MINUTE = 60;
// 空闲判定阈值：必须大于前端 pong 超时（180s），否则后台标签页被节流后会被误判成断线而反复重连
const IDLE_MS = 200_000;
// 断线宽限：切网 / 后台节流 / 链路抖动造成的短暂断线，宽限期内重连沿用原 firstSeen，
// 否则「在线时长」每次重连都归零，看着永远只有几分钟
const DISCONNECT_GRACE_MS = 10 * 60_000;
const SWEEP_MS = 30_000;
// 心跳 15s 一次，10s 检查一次足以在 60s TTL 到期后及时广播离线
const OWNER_TICK_MS = 10_000;
// 连接抖动时合并广播，避免每次 join/leave 都向全部连接发一遍
const BROADCAST_DEBOUNCE_MS = 400;

export function sendToPeer(peer: RealtimePeerLike, data: string) {
  try {
    const result = peer.send(data);
    // crossws 的 send 可能同步返回 bufferedAmount，也可能返回适配器自己的 Promise
    if (result && typeof (result as Promise<void>).catch === "function") {
      void (result as Promise<void>).catch(() => {});
    }
  } catch {
    // 对端已断开时 send 会抛，交给 close 钩子清理
  }
}

function cityLabel(city: Awaited<ReturnType<typeof resolveCity>>): string | null {
  if (city.city) return city.city;
  if (city.province) return city.province;
  if (city.isDomestic) return null;
  return city.country || null;
}

export function buildVisitors(): RealtimeVisitors {
  const current = state();
  // 按需统计：断线宽限期内但已无连接的访客不计入在线数
  const cityCounts = new Map<string, number>();
  let total = 0;
  for (const record of current.visitors.values()) {
    if (record.peers.size === 0) continue;
    total += 1;
    if (!record.city) continue;
    cityCounts.set(record.city, (cityCounts.get(record.city) ?? 0) + 1);
  }
  const cities: RealtimeCityCount[] = [...cityCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"))
    .slice(0, REALTIME_CITY_LIMIT);
  return { total, cities };
}

/**
 * 在线访客明细（含真实 IP）。
 * 仅管理端接口调用——公开 WS 广播走 buildVisitors，只有聚合计数不含 IP。
 */
export function buildVisitorDetails(): RealtimeVisitorDetail[] {
  const current = state();
  return [...current.visitors.entries()]
    .filter(([, record]) => record.peers.size > 0)
    .map(([visitorId, record]) => ({
      visitorId,
      ip: record.ip,
      city: record.city,
      connections: record.peers.size,
      firstSeen: record.firstSeen,
      lastSeen: record.lastSeen,
    }))
    .sort((a, b) => b.lastSeen - a.lastSeen);
}

/** 清理超出断线宽限期的访客；测试可传入 now 模拟时间流逝 */
export function pruneDisconnectedVisitors(now: number = Date.now()) {
  const current = state();
  for (const [visitorId, visitor] of current.visitors) {
    if (visitor.disconnectedAt !== null && now - visitor.disconnectedAt > DISCONNECT_GRACE_MS) {
      current.visitors.delete(visitorId);
    }
  }
}

async function getOwnerSnapshot(): Promise<PublicOwnerStatus | null> {
  return ownerAgentTokenConfigured() ? getPublicOwnerStatus() : null;
}

function broadcast(message: unknown) {
  const current = state();
  const data = JSON.stringify(message);
  for (const { peer } of current.peers.values()) sendToPeer(peer, data);
}

function scheduleVisitorsBroadcast() {
  const current = state();
  if (current.broadcastTimer) return;
  current.broadcastTimer = setTimeout(() => {
    current.broadcastTimer = null;
    const visitors = buildVisitors();
    const message = { type: "visitors", visitors };
    const data = JSON.stringify(message);
    if (data === current.lastVisitorsJson) return;
    current.lastVisitorsJson = data;
    for (const { peer } of current.peers.values()) sendToPeer(peer, data);
  }, BROADCAST_DEBOUNCE_MS);
  current.broadcastTimer.unref?.();
}

async function broadcastOwnerIfChanged() {
  const current = state();
  const owner = await getOwnerSnapshot();
  const data = JSON.stringify(owner);
  if (data === current.lastOwnerJson) return;
  current.lastOwnerJson = data;
  broadcast({ type: "owner", owner });
}

/** 心跳/后台改状态后调用：立即把新状态推给所有在线访客 */
export function publishOwnerStatus() {
  void broadcastOwnerIfChanged();
}

function startTimers() {
  const current = state();
  if (current.ownerTimer && current.sweepTimer) return;

  current.ownerTimer ??= setInterval(() => void broadcastOwnerIfChanged(), OWNER_TICK_MS);
  current.ownerTimer.unref?.();

  current.sweepTimer ??= setInterval(() => {
    const now = Date.now();
    for (const [peerId, record] of current.peers) {
      if (now - record.lastActivity <= IDLE_MS) continue;
      try {
        record.peer.close(1001, "idle");
      } catch {
        // 已断开
      }
      unregisterPeer(peerId);
    }
    pruneDisconnectedVisitors(now);
  }, SWEEP_MS);
  current.sweepTimer.unref?.();
}

function allowJoin(ip: string): boolean {
  const current = state();
  const now = Date.now();
  const entry = current.joinLimits.get(ip);
  if (!entry || now > entry.resetAt) {
    // 简单上限，防止大量伪造 IP 时内存无界增长
    if (current.joinLimits.size >= 20_000) current.joinLimits.clear();
    current.joinLimits.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= JOIN_LIMIT_PER_MINUTE) return false;
  entry.count += 1;
  return true;
}

/** 注册一条连接；超过全局上限或同 IP 建连过快时返回 false（调用方负责 close） */
export function registerPeer(peer: RealtimePeerLike, visitorId: string, ip: string): boolean {
  const current = state();
  if (current.peers.size >= MAX_PEERS || !allowJoin(ip)) return false;

  const now = Date.now();
  const existing = current.visitors.get(visitorId);
  if (existing) {
    existing.peers.add(peer.id);
    // 同浏览器换网络（移动端切 Wi-Fi/流量）时以最新连接的 IP 为准
    if (existing.ip !== ip) {
      existing.ip = ip;
      existing.city = null; // 换了出口 IP，城市要重新解析
    }
    existing.lastSeen = now;
    existing.disconnectedAt = null;
  } else {
    current.visitors.set(visitorId, {
      city: null,
      ip,
      peers: new Set([peer.id]),
      firstSeen: now,
      lastSeen: now,
      disconnectedAt: null,
    });
  }
  current.peers.set(peer.id, { peer, visitorId, lastActivity: Date.now() });
  startTimers();

  // 城市解析走本地 qqwry 缓存，异步完成后补一次广播
  void resolveCity(ip)
    .then(city => {
      const label = cityLabel(city);
      if (!label) return;
      const record = current.visitors.get(visitorId);
      if (!record || !record.peers.has(peer.id) || record.city) return;
      if (record.ip !== ip) return; // 期间换了出口 IP，这次解析结果作废
      record.city = label;
      scheduleVisitorsBroadcast();
    })
    .catch(() => {});

  scheduleVisitorsBroadcast();
  return true;
}

export function unregisterPeer(peerId: string) {
  const current = state();
  const record = current.peers.get(peerId);
  if (!record) return;
  current.peers.delete(peerId);

  const visitor = current.visitors.get(record.visitorId);
  if (visitor) {
    visitor.peers.delete(peerId);
    // 不立刻删记录：宽限期内重连沿用原 firstSeen，否则在线时长每次重连都归零
    if (visitor.peers.size === 0) visitor.disconnectedAt = Date.now();
  }
  scheduleVisitorsBroadcast();
}

export function touchPeer(peerId: string) {
  const current = state();
  const record = current.peers.get(peerId);
  if (!record) return;
  record.lastActivity = Date.now();
  const visitor = current.visitors.get(record.visitorId);
  if (visitor) visitor.lastSeen = record.lastActivity;
}

/** 新连接的首帧：一次拿到站主状态与访客聚合 */
export async function sendSnapshot(peer: RealtimePeerLike) {
  const owner = await getOwnerSnapshot();
  sendToPeer(peer, JSON.stringify({ type: "snapshot", owner, visitors: buildVisitors() }));
  state().lastOwnerJson = JSON.stringify(owner);
}

/** 连接是否仍注册（open 里 await 之后确认对端没提前断开） */
export function hasPeer(peerId: string): boolean {
  return state().peers.has(peerId);
}

/** 仅供测试：清空状态与定时器 */
export function resetRealtimeStateForTests() {
  const current = state();
  if (current.broadcastTimer) clearTimeout(current.broadcastTimer);
  if (current.ownerTimer) clearInterval(current.ownerTimer);
  if (current.sweepTimer) clearInterval(current.sweepTimer);
  globalState.__imqi1RealtimeState = createState();
}
