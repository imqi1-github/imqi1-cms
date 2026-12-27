import { onMounted, ref } from "vue";

/**
 * 水合安全的日期格式化。
 *
 * SSR 与客户端首帧都用绝对日期（UTC），水合完成后才切成相对时间（「3天前」）。
 * 若首帧就用相对时间，SSR 渲染时算出的 now 与客户端算出的 now 不同，
 * 会触发 hydration text content mismatch。
 *
 * 每个组件实例各持一份 isHydrated（不用模块级单例 —— 那是跨请求共享状态）。
 */
export function useHydratedDate() {
  const isHydrated = ref(false);

  onMounted(() => {
    isHydrated.value = true;
  });

  function format(date: string | Date): string {
    return formatHydratedDate(date, isHydrated.value);
  }

  return { isHydrated, format };
}
