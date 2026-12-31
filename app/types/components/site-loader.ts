/** 首屏加载器组件 props */
export interface SiteLoaderProps {
  /** 页面已就绪：字标整体变实后播放像素网格揭示并结束 */
  ready?: boolean;
  /** 减少动效：跳过光带扫动与网格动画 */
  reduced?: boolean;
}
