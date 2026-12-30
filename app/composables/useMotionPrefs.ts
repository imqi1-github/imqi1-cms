import { onMounted, ref } from "vue";

/**
 * 动效偏好：用户是否在系统里要求「减少动态效果」（prefers-reduced-motion）。
 *
 * 返回值是响应式 ref，但只在挂载时求值一次（偏好设置运行中变更极少，
 * 实时监听反而会引入额外监听器）。SSR 侧恒为 false —— 服务端没有 matchMedia，
 * 且首帧必须与服务端渲染出的 DOM 一致（否则会触发 hydration class mismatch）。
 */
export function useMotionPrefs() {
  const reduced = ref(false);

  onMounted(() => {
    reduced.value = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  return { reduced };
}
