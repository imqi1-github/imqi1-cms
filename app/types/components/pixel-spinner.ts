/** 像素加载指示器组件 props */
export interface PixelSpinnerProps {
  /** 单格边长（px） */
  cell?: number;
  /** 颜色：brand=主题蓝 / white=浅色字上 / inherit=继承父级文字色 */
  tone?: "brand" | "white" | "inherit";
}
