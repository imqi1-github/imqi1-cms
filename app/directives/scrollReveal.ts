/**
 * 滚动渐入自定义指令
 * 使用方式：v-scroll-reveal 或 v-scroll-reveal="options" 或 v-scroll-reveal.no-transform
 *
 * 元素进入视口时从 opacity:0 + translateY 渐入到可见。
 * - 共享 IntersectionObserver（按 threshold|rootMargin 签名缓存），避免每元素一个 observer。
 * - SSR 由 getSSRProps 注入 data-scroll-reveal 属性，保证首屏即隐藏、无 FOUC。
 * - 进入视口后加 data-revealed 触发 CSS 过渡，取消观察，并调用可选 onReveal 回调。
 *
 * 显现时机统一在此判定：页面进入中已在视口内的元素直接出现，
 * 页面可见后挂载的元素渐入，视口外元素等进入视口再渐入。
 *
 * 配置项见 ~/types/scroll-reveal 的 ScrollRevealOptions。
 */

import type { Directive, DirectiveBinding } from "vue";

import type { ScrollRevealOptions } from "~/types/scroll-reveal";
import { prefersReducedMotion } from "~/composables/useReducedMotion";

const DATA_ATTR = "data-scroll-reveal";
const REVEALED_ATTR = "data-revealed";
const NO_TRANSFORM_ATTR = "data-no-transform";
const INSTANT_ATTR = "data-reveal-instant";
const CSS_VAR_Y = "--scroll-reveal-y";

// 元素一进入视口即显现，避免靠近视口底部时长时间空白。
const DEFAULT_THRESHOLD = 0;
const DEFAULT_ROOT_MARGIN = "0px";

const observerCache = new Map<string, IntersectionObserver>();
const revealCallbacks = new WeakMap<HTMLElement, ((el: HTMLElement) => void) | undefined>();
const elementObserver = new WeakMap<HTMLElement, IntersectionObserver>();
const waiting = new Set<HTMLElement>();
const elementShift = new WeakMap<HTMLElement, number>();

interface RevealSetup {
  opts: ScrollRevealOptions;
  noTransform: boolean;
  pageVisibleAtMount: boolean;
}

const revealSetup = new WeakMap<HTMLElement, RevealSetup>();
const pendingMeasure: HTMLElement[] = [];
let measureScheduled = false;

/** 首屏遮罩撤下、路由转场结束后为 true */
let pageVisible = false;

function isRectInViewport(rect: Pick<DOMRect, "top" | "bottom">, shift: number, viewportHeight: number): boolean {
  return rect.top - shift < viewportHeight && rect.bottom - shift > 0;
}

function reveal(el: HTMLElement, instant = false) {
  if (instant) el.setAttribute(INSTANT_ATTR, "");
  el.setAttribute(REVEALED_ATTR, "");
  waiting.delete(el);
  elementObserver.get(el)?.unobserve(el);
  const cb = revealCallbacks.get(el);
  if (cb) {
    revealCallbacks.delete(el);
    cb(el);
  }
}

/** 页面开始进入：期间挂载且已在视口内的元素不播渐入 */
export function markPageEntering() {
  pageVisible = false;
}

/** 页面已可见：等待期间已进入视口的元素直接显现，不补播渐入 */
export function markPageVisible() {
  if (pageVisible) return;
  pageVisible = true;
  requestAnimationFrame(() => {
    if (!pageVisible) return;
    const viewportHeight = window.innerHeight;
    const visible: HTMLElement[] = [];
    // 先集中读布局，再统一写 DOM，避免逐个元素强制回流。
    for (const el of waiting) {
      const rect = el.getBoundingClientRect();
      if (isRectInViewport(rect, elementShift.get(el) ?? 0, viewportHeight)) visible.push(el);
    }
    for (const el of visible) reveal(el, true);
  });
}

// 修饰符名在模板里写作 .no-transform，编译器会保留连字符。
function hasNoTransform(binding: DirectiveBinding<ScrollRevealOptions | undefined>): boolean {
  const modifiers = binding.modifiers as Record<string, boolean> | undefined;
  return modifiers?.noTransform === true || modifiers?.["no-transform"] === true || binding.value?.noTransform === true;
}

function getObserver(threshold: number, rootMargin: string): IntersectionObserver {
  const key = `${threshold}|${rootMargin}`;
  const cached = observerCache.get(key);
  if (cached) return cached;

  const observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting || !pageVisible) continue;
        reveal(entry.target as HTMLElement);
      }
    },
    { threshold, rootMargin },
  );
  observerCache.set(key, observer);
  return observer;
}

function scheduleMeasure() {
  if (measureScheduled) return;
  measureScheduled = true;
  setTimeout(flushMeasure, 0);
}

function flushMeasure() {
  measureScheduled = false;
  const queue = pendingMeasure.splice(0);
  const viewportHeight = window.innerHeight;
  const measured: Array<{ el: HTMLElement; setup: RevealSetup; shift: number; inViewport: boolean }> = [];

  // 两阶段处理：先把整批 rect 读完，再写属性和建立 observer。
  for (const el of queue) {
    const setup = revealSetup.get(el);
    if (!setup) continue;
    const shift = setup.noTransform ? 0 : (setup.opts.translateY ?? 30);
    const rect = el.getBoundingClientRect();
    measured.push({ el, setup, shift, inViewport: isRectInViewport(rect, shift, viewportHeight) });
  }

  for (const { el, setup, shift, inViewport } of measured) {
    elementShift.set(el, shift);
    if (inViewport) el.setAttribute(NO_TRANSFORM_ATTR, "");

    if (!setup.pageVisibleAtMount && inViewport) {
      reveal(el, true);
      continue;
    }

    waiting.add(el);
    const threshold = setup.opts.threshold ?? DEFAULT_THRESHOLD;
    const rootMargin = setup.opts.rootMargin ?? DEFAULT_ROOT_MARGIN;
    const observer = getObserver(threshold, rootMargin);
    elementObserver.set(el, observer);
    observer.observe(el);
  }
}

const scrollRevealDirective: Directive<HTMLElement, ScrollRevealOptions | undefined> = {
  // SSR 属性让首屏隐藏且无 FOUC；no-transform 同步写入，避免客户端补属性时闪动。
  getSSRProps(binding) {
    if (binding.value?.disabled === true) return {};
    return hasNoTransform(binding) ? { [DATA_ATTR]: "", [NO_TRANSFORM_ATTR]: "" } : { [DATA_ATTR]: "" };
  },

  // 客户端新建元素在插入 DOM 前打标记，避免先以 opacity:1 显示再补渐入。
  created(el, binding) {
    if (binding.value?.disabled === true) return;
    el.setAttribute(DATA_ATTR, "");
    if (hasNoTransform(binding)) el.setAttribute(NO_TRANSFORM_ATTR, "");
  },

  mounted(el, binding) {
    const opts = binding.value ?? {};
    if (opts.disabled === true) return;
    el.setAttribute(DATA_ATTR, "");
    if (hasNoTransform(binding)) el.setAttribute(NO_TRANSFORM_ATTR, "");

    revealCallbacks.set(el, opts.onReveal);
    if (prefersReducedMotion()) {
      reveal(el, true);
      return;
    }

    if (opts.translateY != null) el.style.setProperty(CSS_VAR_Y, `${opts.translateY}px`);
    if (opts.delay != null) el.style.transitionDelay = `${opts.delay}ms`;

    revealSetup.set(el, { opts, noTransform: hasNoTransform(binding), pageVisibleAtMount: pageVisible });
    pendingMeasure.push(el);
    scheduleMeasure();
  },

  unmounted(el) {
    elementObserver.get(el)?.unobserve(el);
    elementObserver.delete(el);
    revealCallbacks.delete(el);
    waiting.delete(el);
    const index = pendingMeasure.indexOf(el);
    if (index >= 0) pendingMeasure.splice(index, 1);
  },
};

export default scrollRevealDirective;
