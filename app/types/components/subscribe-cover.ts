export interface SubscribeCoverProps {
  /** 封面图地址；为空时组件不渲染 */
  cover?: string | null;
  /** 文章标题（用作 alt 与加载失败时的首字兜底） */
  title: string;
  /** 点击跳转链接；不传则渲染为静态缩略图（外层整卡已是链接时避免嵌套 <a>） */
  href?: string | null;
  /** 开启图片 pointer glow（宿主卡片未自带 data-glow 时使用） */
  glow?: boolean;
  /** 加载失败时在缩略图下方显示原因文字 */
  showErrorText?: boolean;
}
