import { ref } from "vue";

/**
 * 前台 SPA 页面转场（像素瓦片 cover + reveal）是否进行中。
 *
 * 首屏加载遮罩（SiteLoader）与后台路由恒为 false，只在 app.vue 启动瓦片转场时置 true、
 * 瓦片散开（或被取消）后复位。供 v-scroll-reveal 指令与各页自管渐入逻辑读取：
 * 转场期间视口内元素直接出现，不播渐入过渡。
 */
export const pageTransitionActive = ref(false);

export function isPageTransitionActive(): boolean {
  return pageTransitionActive.value;
}

export function setPageTransitionActive(active: boolean): void {
  pageTransitionActive.value = active;
}
