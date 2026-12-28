/** 分页导航组件 props */
export interface PaginationNavProps {
  /** 当前页码（从 1 开始） */
  page: number;
  /** 总页数 */
  totalPages: number;
  /** 无障碍标签，默认「分页」 */
  ariaLabel?: string;
  /** 页码按钮窗口最多显示几个，默认 5 */
  maxVisible?: number;
}
