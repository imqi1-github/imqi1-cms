import type { PublicOwnerStatus } from "#shared/owner";
import type { RealtimeClientMessage, RealtimeServerMessage, RealtimeVisitors } from "#shared/realtime";
import type { RealtimeSink } from "~/types/composables/realtime";
import type { OwnerStatusResponse } from "~/types/apis/owner";

// 一个标签页只保持一条连接；跨路由切换不重建
const VISITOR_ID_KEY = "imqi1:visitor-id";
const PING_INTERVAL_MS = 25_000;
// 后台标签页定时器会被节流（Chrome 隐藏页最低 1 分钟一次），pong 超时必须远大于节流后的 ping 间隔，
// 否则后台标签页会被误判成半开连接而主动断开 → 立刻重连 → 每 1~2 分钟一轮死循环
const PONG_TIMEOUT_MS = 180_000;
const RECONNECT_MAX_MS = 30_000;
const FALLBACK_POLL_MS = 30_000;

interface RealtimeController {
  start(): void;
  reconnectNow(): void;
}

const globalClient = globalThis as unknown as { __imqi1RealtimeClient?: RealtimeController };

let ephemeralVisitorId = "";

function randomId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** 同浏览器多标签共用同一访客 ID，服务端据此把多开标签算作一个人 */
function getVisitorId(): string {
  try {
    const stored = localStorage.getItem(VISITOR_ID_KEY);
    if (stored && /^[a-z0-9-]{8,64}$/i.test(stored)) return stored;
    const id = randomId();
    localStorage.setItem(VISITOR_ID_KEY, id);
    return id;
  } catch {
    // 隐私模式下 localStorage 不可写：退化为本标签页内去重
    ephemeralVisitorId ||= randomId();
    return ephemeralVisitorId;
  }
}

function createController(sink: RealtimeSink): RealtimeController {
  let socket: WebSocket | null = null;
  let started = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let reconnectAttempts = 0;
  let lastPongAt = 0;
  let pollInFlight = false;

  function clearReconnect() {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  function stopPing() {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
  }

  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  }

  function isSocketOpen(): boolean {
    return socket?.readyState === WebSocket.OPEN;
  }

  async function pollOwner() {
    // WS 已连上时以推送为准，避免两条通道互相覆盖
    if (pollInFlight || isSocketOpen()) return;
    pollInFlight = true;
    try {
      const res = await $fetch<OwnerStatusResponse>("/api/owner/status");
      if (!isSocketOpen()) sink.setOwner(res.data);
    } catch {
      // 公开接口失败不打扰访客，保留上一次状态
    } finally {
      pollInFlight = false;
    }
  }

  function startPolling() {
    if (pollTimer) return;
    void pollOwner();
    pollTimer = setInterval(() => void pollOwner(), FALLBACK_POLL_MS);
  }

  function handleMessage(raw: string) {
    if (raw.length > 8192) return;
    let message: RealtimeServerMessage;
    try {
      message = JSON.parse(raw) as RealtimeServerMessage;
    } catch {
      return;
    }
    switch (message.type) {
      case "snapshot":
        sink.setOwner(message.owner);
        sink.setVisitors(message.visitors);
        lastPongAt = Date.now();
        break;
      case "owner":
        sink.setOwner(message.owner);
        break;
      case "visitors":
        sink.setVisitors(message.visitors);
        break;
      case "pong":
        lastPongAt = Date.now();
        break;
    }
  }

  function startPing() {
    stopPing();
    pingTimer = setInterval(() => {
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastPongAt > PONG_TIMEOUT_MS) {
        socket.close();
        return;
      }
      const message: RealtimeClientMessage = { type: "ping" };
      try {
        socket.send(JSON.stringify(message));
      } catch {
        // 发送失败由 close 流程兜底
      }
    }, PING_INTERVAL_MS);
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    const base = Math.min(RECONNECT_MAX_MS, 1000 * 2 ** Math.min(reconnectAttempts, 5));
    // 抖动避免服务重启后所有访客同一秒重连
    const delay = Math.round(base * (0.8 + Math.random() * 0.4));
    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  function connect() {
    if (socket) return;
    clearReconnect();

    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${protocol}//${location.host}/api/realtime?vid=${encodeURIComponent(getVisitorId())}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }
    socket = ws;

    ws.onopen = () => {
      reconnectAttempts = 0;
      lastPongAt = Date.now();
      sink.setConnected(true);
      stopPolling();
      startPing();
    };

    ws.onmessage = event => {
      if (typeof event.data === "string") handleMessage(event.data);
    };

    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      sink.setConnected(false);
      // 断线后不再展示旧的在线人数，改由轮询维持站主状态
      sink.setVisitors(null);
      stopPing();
      startPolling();
      scheduleReconnect();
    };

    ws.onerror = () => {
      // 浏览器随后会触发 close，重连逻辑统一放在 onclose
    };
  }

  function onVisibilityChange() {
    if (document.visibilityState === "visible") reconnectNow();
  }

  function onOnline() {
    reconnectNow();
  }

  function reconnectNow() {
    if (socket) return;
    reconnectAttempts = 0;
    connect();
  }

  return {
    start() {
      if (started) return;
      started = true;
      startPolling();
      connect();
      document.addEventListener("visibilitychange", onVisibilityChange);
      window.addEventListener("online", onOnline);
    },
    reconnectNow,
  };
}

export function useRealtimeStatus() {
  const owner = useState<PublicOwnerStatus | null>("realtime:owner", () => null);
  const visitors = useState<RealtimeVisitors | null>("realtime:visitors", () => null);
  const connected = useState<boolean>("realtime:connected", () => false);

  if (import.meta.client) {
    // 挂在 globalThis：dev 热重载重建模块时不会叠加第二条连接
    globalClient.__imqi1RealtimeClient ??= createController({
      setOwner: value => {
        owner.value = value;
      },
      setVisitors: value => {
        visitors.value = value;
      },
      setConnected: value => {
        connected.value = value;
      },
    });
    globalClient.__imqi1RealtimeClient.start();
  }

  return { owner, visitors, connected };
}
