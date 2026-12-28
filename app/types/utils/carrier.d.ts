/**
 * 运营商识别类型定义
 */

/** 识别后的运营商展示信息 */
export interface CarrierInfo {
  /** 运营商显示名（用于 tooltip） */
  name: string;
  /** Iconify 图标名（app:carrier-* 或通用兜底） */
  icon: string;
}
