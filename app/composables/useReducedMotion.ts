/**
 * 系统「减少动态效果」偏好（prefers-reduced-motion: reduce）。
 *
 * 与 useMotionPrefs 的区别：后者是 SSR 恒 false 的响应式 ref（用于按偏好切换布局），
 * 这个是同步查询（用于「此刻要不要做动画」的一次性判断）。
 *
 * 用 typeof window 判定而非 import.meta.client：SSR 环境本就没有 window，
 * 判定结果同样是 false，而测试环境可直接注入 window.matchMedia。
 */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
