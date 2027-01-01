/**
 * 指针跟随高亮的全局装配。
 *
 * 装一条**委托的 pointermove 监听**（按 [data-glow] 找最近祖先），
 * 把指针在元素内的位置写进 --glow-x / --glow-y；
 * 样式由 app/assets/css/pointer-glow.css 消费。
 *
 * 做成插件而不是组件：任何页面只要给元素加 data-glow 就自动生效，
 * 不需要在每个使用处调一次 composable。读 getBoundingClientRect 前用 rAF 合并，
 * 同一帧最多读一次，避免逐事件触发回流。
 */
export default defineNuxtPlugin(() => {
  // 触屏窄屏与减少动效都不消费指针变量：不挂监听，减少 pointermove 处理与逐帧 DOM 写入
  if (window.matchMedia("(max-width: 767px), (prefers-reduced-motion: reduce)").matches) return;

  let pending = false;
  let lastEvent: PointerEvent | null = null;

  const handle = () => {
    pending = false;
    const event = lastEvent;
    lastEvent = null;
    if (!event) return;

    const target = (event.target as HTMLElement | null)?.closest?.("[data-glow], [data-glow-text]");
    if (!(target instanceof HTMLElement)) return;

    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    target.style.setProperty("--pointer-x", `${x.toFixed(2)}%`);
    target.style.setProperty("--pointer-y", `${y.toFixed(2)}%`);
  };

  window.addEventListener(
    "pointermove",
    event => {
      lastEvent = event;
      if (pending) return;
      pending = true;
      requestAnimationFrame(handle);
    },
    { passive: true },
  );
});
