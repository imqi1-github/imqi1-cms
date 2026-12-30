import { onMounted } from "vue";
import { tryOnScopeDispose } from "@vueuse/core";

/** 全应用共享单条 scroll 监听与 rAF 调度，订阅不立即执行以免 SSR 水合不一致。 */
const subscribers = new Set<(scrollY: number, innerHeight: number) => void>();
let listening = false;
let rafPending = false;

const runFrame = () => {
  rafPending = false;
  if (subscribers.size === 0) return;
  const scrollY = window.scrollY;
  const innerHeight = window.innerHeight;
  subscribers.forEach(cb => cb(scrollY, innerHeight));
};

const onScroll = () => {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(runFrame);
};

const attach = () => {
  if (listening) return;
  listening = true;
  window.addEventListener("scroll", onScroll, { passive: true });
};

const detach = () => {
  if (!listening) return;
  listening = false;
  window.removeEventListener("scroll", onScroll);
};

export function useScrollRaf(cb: (scrollY: number, innerHeight: number) => void): void {
  if (import.meta.client) {
    subscribers.add(cb);
    attach();
    // 首次执行延后到 onMounted（水合后）：setup 同步赋值会在 scroll restoration 下
    // 让客户端首帧 isScrolled 等与服务端不一致，触发 hydration class mismatch
    onMounted(() => {
      cb(window.scrollY, window.innerHeight);
    });
  }
  tryOnScopeDispose(() => {
    subscribers.delete(cb);
    if (subscribers.size === 0) detach();
  });
}
