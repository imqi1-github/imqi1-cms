/**
 * `:::name ... :::` 自定义容器的行级识别规则，app 侧切分器与服务端纯文本转换共用。
 */
export const CONTAINER_NAME = "[a-zA-Z][a-zA-Z0-9-]*";
export const CONTAINER_OPEN_RE = new RegExp(`^:::(${CONTAINER_NAME})\\b`);
export const CONTAINER_CLOSE_RE = /^:::\s*$/;
/** 围栏代码块起始行：围栏内的 ::: 视为字面量 */
export const FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})/;

/** 服务端 server/utils/markdown.ts 支持的全部容器名；新增容器先在这里登记 */
export const CONTAINER_TYPES = [
  "live-photo",
  "video",
  "callout",
  "card",
  "simple-card",
  "swiper",
  "waterfall",
  "repo",
  "music",
  "details",
] as const;
export type ContainerType = (typeof CONTAINER_TYPES)[number];

/** 容器名 → 中文标签：编辑器占位块与 RSS 纯文本占位共用 */
export const CONTAINER_LABELS: Record<ContainerType, string> = {
  "live-photo": "实况照片",
  video: "视频",
  callout: "提示框",
  card: "链接卡片",
  "simple-card": "外链卡片",
  swiper: "轮播图",
  waterfall: "瀑布流",
  repo: "仓库卡片",
  music: "音乐播放器",
  details: "折叠区块",
};
