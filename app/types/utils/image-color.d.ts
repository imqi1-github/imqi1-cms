/** 图片整体色调取色结果：rgb 为已调到发光亮度的分量；图片无明确色调或读取失败时为 null */
export interface ImageAccent {
  rgb: [number, number, number] | null;
}

export interface ImageAccentOptions {
  /** 取主色相的互补色（转 180°），让 glow 与图片拉开对比 */
  invert?: boolean;
}
