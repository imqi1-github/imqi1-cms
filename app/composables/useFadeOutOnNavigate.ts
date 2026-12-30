/**
 * SPA 导航时在新页顶层 await 的过渡占位（保持异步 setup 形态）。
 *
 * 旧页的滞留与切换时机由 app.vue 的路由守卫统一处理：普通模式等像素瓦片完全盖满才放行导航，
 * 减少动效模式等旧页淡出完成再放行。页面顶层 `await useFadeOutOnNavigate()` 仅用于维持异步 setup，
 * 让 `<NuxtPage>` 的 Suspense 在路由切换期间维持旧页 DOM。
 *
 * 仅客户端 SPA 导航有意义；SSR 与首屏 hydration 为 no-op。
 */
export function useFadeOutOnNavigate(): Promise<void> {
  return Promise.resolve();
}
