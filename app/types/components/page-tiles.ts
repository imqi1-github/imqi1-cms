/** 页面切换像素瓦片转场组件 props */
export interface PageTilesProps {
  /** idle=隐藏 / cover=像素瓦片覆盖旧页 / reveal=像素瓦片缩没露出新页 */
  phase?: "idle" | "cover" | "reveal";
}
