export type StatusSlideKey = "owner" | "visitors";

export interface StatusSlide {
  key: StatusSlideKey;
}

/** 单张幻灯片的跑马灯测量结果 */
export interface StatusMarqueeMetric {
  overflowing: boolean;
  distance: number;
  contentWidth: number;
}
