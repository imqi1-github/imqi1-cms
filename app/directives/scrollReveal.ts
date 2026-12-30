/**
 * 滚动渐入自定义指令
 * 使用方式：v-scroll-reveal 或 v-scroll-reveal="options" 或 v-scroll-reveal.no-transform
 *
 * 元素进入视口时从 opacity:0 + translateY 渐入到可见。
 * - 共享 IntersectionObserver（按 threshold|rootMargin 签名缓存），避免每元素一个 observer。
 * - SSR 由 getSSRProps 注入 data-scroll-reveal 属性，保证首屏即隐藏、无 FOUC。
 * - 进入视口后加 data-revealed 触发 CSS 过渡，取消观察，并调用可选 onReveal 回调。
 *
 * 配置项见 ~/types/scroll-reveal 的 ScrollRevealOptions。
 */

import type { Directive, DirectiveBinding } from "vue";

import type { ScrollRevealOptions } from "~/types/scroll-reveal";
import { isPageTransitionActive } from "~/composables/usePageTransitionState";
import { prefersReducedMotion } from "~/composables/useReducedMotion";
import { instantRevealScrollElement, isRevealInViewport } from "~/utils/instantReveal";

const DATA_ATTR = "data-scroll-reveal";
const REVEALED_ATTR = "data-revealed";
const NO_TRANSFORM_ATTR = "data-no-transform";
const CSS_VAR_Y = "--scroll-reveal-y";

// 默认配置：元素一进入视口即显现（threshold 0 + 无底部收窄），
// 避免元素已位于屏幕内但因靠近视口底部而不显示。
const DEFAULT_THRESHOLD = 0;
const DEFAULT_ROOT_MARGIN = "0px";

// 按 threshold|rootMargin 签名复用 observer
const observerCache = new Map<string, IntersectionObserver>();
// per-element 的 onReveal 回调
const revealCallbacks = new WeakMap<HTMLElement, ((el: HTMLElement) => void) | undefined>();
// per-element 所属 observer（卸载时反观察）
const elementObserver = new WeakMap<HTMLElement, IntersectionObserver>();

function getObserver(threshold: number, rootMargin: string): IntersectionObserver {
  const key = `${threshold}|${rootMargin}`;
  const cached = observerCache.get(key);
  if (cached) return cached;

  const observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        // 页面切换转场期间（像素瓦片仍盖着新页）命中视口的元素直接出现，不播渐入
        if (isPageTransitionActive()) instantRevealScrollElement(el);
        else el.setAttribute(REVEALED_ATTR, "");
        observer.unobserve(el);
        const cb = revealCallbacks.get(el);
        if (cb) {
          revealCallbacks.delete(el);
          cb(el);
        }
      }
    },
    { threshold, rootMargin },
  );
  observerCache.set(key, observer);
  return observer;
}

// 修饰符名在模板里写作 .no-transform，编译器原样保留连字符（键为 "no-transform"），
// 与 value 里的 noTransform 驼峰写法并存，两种都要认。
function hasNoTransform(binding: DirectiveBinding<ScrollRevealOptions | undefined>): boolean {
  const modifiers = binding.modifiers as Record<string, boolean> | undefined;
  return modifiers?.noTransform === true || modifiers?.["no-transform"] === true || binding.value?.noTransform === true;
}

const scrollRevealDirective: Directive<HTMLElement, ScrollRevealOptions | undefined> = {
  // SSR：注入 data-scroll-reveal 属性，CSS 在首屏即应用 opacity:0，避免 hydration 闪烁。
  // 同时根据 binding 同步注入 data-no-transform，避免 .no-transform 元素在 SSR 首屏被
  // 默认 translateY 规则命中、待客户端 mounted 才补上属性造成 FOUC（CSS 见 app/assets/styles/scroll-reveal.css）。
  getSSRProps(binding) {
    if (binding.value?.disabled === true) return {};
    return hasNoTransform(binding) ? { [DATA_ATTR]: "", [NO_TRANSFORM_ATTR]: "" } : { [DATA_ATTR]: "" };
  },

  mounted(el, binding) {
    const opts = binding.value ?? {};
    if (opts.disabled === true) return;
    el.setAttribute(DATA_ATTR, "");

    if (hasNoTransform(binding)) el.setAttribute(NO_TRANSFORM_ATTR, "");

    // 首屏可见元素只淡入不位移（挂载时 opacity 仍为 0；rect 含待位移量，需扣掉）
    const inViewportAtMount = isRevealInViewport(el, opts.translateY ?? 30);
    if (inViewportAtMount) el.setAttribute(NO_TRANSFORM_ATTR, "");

    // 减少动效偏好：直接标记为已显现，不做观察与过渡（样式见 assets/css/reduced-motion.css）
    if (prefersReducedMotion()) {
      el.setAttribute(REVEALED_ATTR, "");
      opts.onReveal?.(el);
      return;
    }

    if (opts.translateY != null) {
      el.style.setProperty(CSS_VAR_Y, `${opts.translateY}px`);
    }
    if (opts.delay != null) {
      el.style.transitionDelay = `${opts.delay}ms`;
    }

    // 页面切换转场进行中挂载、且已在视口内：直接出现（无渐入过渡），
    // 否则动画会在瓦片遮罩揭开后被看见。遮罩散开后才进入视口的仍走 IntersectionObserver 渐入。
    if (isPageTransitionActive() && inViewportAtMount) {
      instantRevealScrollElement(el);
      opts.onReveal?.(el);
      return;
    }

    revealCallbacks.set(el, opts.onReveal);

    const threshold = opts.threshold ?? DEFAULT_THRESHOLD;
    const rootMargin = opts.rootMargin ?? DEFAULT_ROOT_MARGIN;
    const observer = getObserver(threshold, rootMargin);
    elementObserver.set(el, observer);
    observer.observe(el);
  },

  unmounted(el) {
    elementObserver.get(el)?.unobserve(el);
    elementObserver.delete(el);
    revealCallbacks.delete(el);
  },
};

export default scrollRevealDirective;
