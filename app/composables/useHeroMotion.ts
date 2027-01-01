import { ref, type Ref } from "vue";
import { useDebounceFn, useEventListener } from "@vueuse/core";

import { prefersReducedMotion } from "~/composables/useReducedMotion";
import { useScrollRaf } from "~/composables/useScrollRaf";

/**
 * Hero 动效驱动器：把「滚动进度」和「指针位置」写进根元素的 CSS 变量，
 * 由各层用 calc() 消费 —— JS 每帧只写 3 个自定义属性，其余位移/淡出全在合成层完成。
 *
 * 写入的变量：
 *   --p         滚动穿过 hero 的进度 0..1（hero 顶边贴到视口顶 = 0，整屏滚过 = 1）
 *   --pointer-nx 指针横向位置 -1..1（视口中心 = 0）
 *   --py        指针纵向位置 -1..1
 *
 * 指针位置带 rAF 插值缓动（指针停下即自动停掉 rAF，不空转耗电）。
 *
 * 注意：这里只写 CSS 变量、不写 Vue 响应式状态（除 percent 读数），
 * 避免每帧触发组件重渲染。
 */
export function useHeroMotion(root: Ref<HTMLElement | null>) {
  /** 0..100 的整数百分比，给「已读 xx%」这类文本读数用（仅在整数变化时更新） */
  const percent = ref(0);

  // hero 在文档中的位置与高度：缓存后每帧纯算术，避免逐帧 getBoundingClientRect 触发回流
  let metrics: { top: number; height: number } | null = null;
  // hero 已完全滚出视口时不再写变量：祖先上的自定义属性一变，整棵子树都要重算样式
  let offscreen = false;
  const invalidateMetrics = () => {
    metrics = null;
    offscreen = false;
  };

  // 指针跟随只在真实鼠标设备且非窄屏开启：触屏/窄屏不跟随，hero 固定居中
  const pointerEnabled =
    typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches && !prefersReducedMotion();
  const isNarrow = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;

  // 指针插值状态
  let targetX = 0;
  let targetY = 0;
  let currentX = 0;
  let currentY = 0;
  let pointerRaf = 0;
  let lastPercent = -1;

  const writePointer = (node: HTMLElement) => {
    node.style.setProperty("--pointer-nx", currentX.toFixed(4));
    node.style.setProperty("--py", currentY.toFixed(4));
  };

  const pointerTick = () => {
    currentX += (targetX - currentX) * 0.09;
    currentY += (targetY - currentY) * 0.09;

    const node = root.value;
    if (node) writePointer(node);

    // 已收敛 → 停掉 rAF，等下一次 pointermove 再唤醒
    if (Math.abs(targetX - currentX) < 0.0005 && Math.abs(targetY - currentY) < 0.0005) {
      currentX = targetX;
      currentY = targetY;
      if (node) writePointer(node);
      pointerRaf = 0;
      return;
    }
    pointerRaf = requestAnimationFrame(pointerTick);
  };

  const wakePointer = () => {
    if (offscreen || !pointerEnabled) return;
    if (!pointerRaf) pointerRaf = requestAnimationFrame(pointerTick);
  };

  const resetPointer = () => {
    targetX = 0;
    targetY = 0;
    currentX = 0;
    currentY = 0;
    if (pointerRaf) {
      cancelAnimationFrame(pointerRaf);
      pointerRaf = 0;
    }
    const node = root.value;
    if (node) writePointer(node);
  };

  // window / document 只在客户端存在，SSR 阶段整段跳过
  if (import.meta.client) {
    if (pointerEnabled) {
      useEventListener(
        window,
        "pointermove",
        (event: PointerEvent) => {
          if (isNarrow()) return;
          targetX = (event.clientX / window.innerWidth) * 2 - 1;
          targetY = (event.clientY / window.innerHeight) * 2 - 1;
          wakePointer();
        },
        { passive: true },
      );

      // 指针离开窗口时回中，避免 hero 一直停在边缘偏移
      useEventListener(window, "pointerleave", () => {
        targetX = 0;
        targetY = 0;
        wakePointer();
      });
    }

    useEventListener(
      window,
      "resize",
      useDebounceFn(() => {
        invalidateMetrics();
        if (isNarrow()) resetPointer();
      }, 150),
      { passive: true },
    );

    // 字体替换会改变 hero 高度，缓存的 top+height 需重算
    if (document.fonts) {
      document.fonts.ready.then(invalidateMetrics);
    }
  }

  useScrollRaf((scrollY, _innerHeight) => {
    const node = root.value;
    if (!node) return;

    if (!metrics) {
      const rect = node.getBoundingClientRect();
      metrics = { top: rect.top + scrollY, height: rect.height };
    }

    const span = Math.max(metrics.height, 1);
    let p = (scrollY - metrics.top) / span;
    if (p < 0) p = 0;
    else if (p > 1) p = 1;

    const nextOffscreen = p >= 1;
    if (nextOffscreen !== offscreen) {
      offscreen = nextOffscreen;
      if (!offscreen) {
        node.style.setProperty("--p", p.toFixed(4));
        wakePointer();
      }
    } else if (!offscreen) {
      node.style.setProperty("--p", p.toFixed(4));
    }

    const rounded = Math.round(p * 100);
    if (rounded !== lastPercent) {
      lastPercent = rounded;
      percent.value = rounded;
    }
  });

  return { percent };
}
