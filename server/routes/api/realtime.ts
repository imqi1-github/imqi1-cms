import { defineWebSocketHandler } from "h3";

import { resolveClientIp } from "#server/utils/client-ip";
import {
  hasPeer,
  registerPeer,
  sendSnapshot,
  sendToPeer,
  touchPeer,
  unregisterPeer,
} from "#server/utils/realtime";
import type { RealtimeUpgradeRequest } from "#server/types/utils/realtime";

// 只接受浏览器同源页面发起的连接；无 Origin 的客户端（脚本）放行由限流兜底
function isSameOrigin(request: RealtimeUpgradeRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return true;
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))?.split(",")[0]?.trim();
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function readVisitorId(request: RealtimeUpgradeRequest): string | null {
  try {
    const id = new URL(request.url).searchParams.get("vid") ?? "";
    return /^[a-z0-9-]{8,64}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

export default defineWebSocketHandler({
  async open(peer) {
    if (!isSameOrigin(peer.request)) {
      peer.close(1008, "forbidden");
      return;
    }
    const visitorId = readVisitorId(peer.request);
    if (!visitorId) {
      peer.close(1008, "invalid visitor");
      return;
    }
    const readHeader = (name: string) => peer.request.headers.get(name);
    // Nitro dev 走 unix socket ⇒ peer.remoteAddress 为空，此时取代理回传的最右段兜底
    const ip = peer.remoteAddress
      ? resolveClientIp(peer.remoteAddress, readHeader)
      : (readHeader("x-forwarded-for")?.split(",").pop()?.trim() || "unknown");
    if (!registerPeer(peer, visitorId, ip)) {
      peer.close(1013, "busy");
      return;
    }
    if (!hasPeer(peer.id)) return;
    await sendSnapshot(peer);
  },

  message(peer, message) {
    touchPeer(peer.id);
    const text = message.text();
    if (text.length > 64) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    if ((parsed as { type?: unknown } | null)?.type !== "ping") return;
    sendToPeer(peer, JSON.stringify({ type: "pong", at: Date.now() }));
  },

  close(peer) {
    unregisterPeer(peer.id);
  },

  error(peer) {
    unregisterPeer(peer.id);
  },
});
