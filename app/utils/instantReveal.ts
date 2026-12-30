// 视口内渐入元素的「直接出现」辅助：转场/首屏遮罩期间被视口命中的元素不带过渡地显现。

export const REVEAL_INSTANT_ATTR = "data-reveal-instant";

/** 元素是否与当前视口有交集；shift=扣掉待归位的 translateY 位移量后的布局位置 */
export function isRevealInViewport(el: HTMLElement, shift = 0): boolean {
  const rect = el.getBoundingClientRect();
  return rect.top - shift < window.innerHeight && rect.bottom - shift > 0;
}

/** 元素当前待归位的 translateY 位移量（no-transform 元素为 0，否则读 --scroll-reveal-y，默认 30px） */
export function revealShift(el: HTMLElement): number {
  if (el.hasAttribute("data-no-transform")) return 0;
  return Number.parseFloat(el.style.getPropertyValue("--scroll-reveal-y")) || 30;
}

/** 把 [data-scroll-reveal] 元素直接落到终态（无过渡，仅 opacity，不位移） */
export function instantRevealScrollElement(el: HTMLElement): void {
  el.setAttribute("data-no-transform", "");
  el.setAttribute(REVEAL_INSTANT_ATTR, "");
  el.setAttribute("data-revealed", "");
}

/**
 * 给当前视口内尚未显现的 [data-scroll-reveal] 元素打直接显现标记；
 * 视口外的留给 IntersectionObserver 做滚动渐入。
 */
export function instantRevealInViewport(): void {
  if (typeof document === "undefined") return;
  document.querySelectorAll<HTMLElement>("[data-scroll-reveal]:not([data-revealed])").forEach(el => {
    if (isRevealInViewport(el, revealShift(el))) instantRevealScrollElement(el);
  });
}

/**
 * 把一组自带过渡类的渐入元素直接切到终态（无过渡）。
 * 先批量改 class 并提交一次布局，再恢复 inline transition，避免逐个强制回流；
 * 元素在下一轮交互里的正常过渡（如翻页重新渐入）不受影响。
 */
export function instantRevealElements(els: Iterable<HTMLElement>, toFinal: (el: HTMLElement) => void): void {
  const list = Array.from(els);
  if (list.length === 0) return;
  for (const el of list) {
    el.style.transition = "none";
    toFinal(el);
  }
  void list[0]!.offsetHeight;
  for (const el of list) {
    el.style.transition = "";
  }
}
