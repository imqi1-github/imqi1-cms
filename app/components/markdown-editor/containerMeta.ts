/**
 * 自定义 `:::xxx` 容器在编辑器占位块里的展示元信息（图标 + 友好标签）。
 *
 * 容器名集合与中文标签以 shared/markdown-containers.ts 为单一来源，这里只补图标。
 */

import type { CalloutVariant, ContainerMeta, ContainerType } from "~/types/markdown-editor";
import { CONTAINER_LABELS } from "#shared/markdown-containers";

export const CONTAINER_META: Record<ContainerType, ContainerMeta> = {
  "live-photo": { type: "live-photo", label: CONTAINER_LABELS["live-photo"], icon: "lucide:aperture" },
  video: { type: "video", label: CONTAINER_LABELS["video"], icon: "lucide:video" },
  callout: { type: "callout", label: CONTAINER_LABELS["callout"], icon: "lucide:info" },
  card: { type: "card", label: CONTAINER_LABELS["card"], icon: "lucide:layout-template" },
  "simple-card": { type: "simple-card", label: CONTAINER_LABELS["simple-card"], icon: "lucide:link-2" },
  swiper: { type: "swiper", label: CONTAINER_LABELS["swiper"], icon: "lucide:images" },
  waterfall: { type: "waterfall", label: CONTAINER_LABELS["waterfall"], icon: "lucide:gallery-vertical" },
  repo: { type: "repo", label: CONTAINER_LABELS["repo"], icon: "lucide:github" },
  music: { type: "music", label: CONTAINER_LABELS["music"], icon: "lucide:disc-3" },
  details: { type: "details", label: CONTAINER_LABELS["details"], icon: "lucide:chevrons-up-down" },
};

/** 未知容器类型的兜底展示。 */
export const UNKNOWN_CONTAINER_META: ContainerMeta = {
  type: null, // 诚实哨兵：无确定容器类型（不再用 "details" 占位，防未来消费方误判）
  label: "自定义容器",
  icon: "lucide:box",
};

/**
 * 解析 callout 的变体（success/warning/error/info），用于占位块按变体着色。
 * 非 callout 容器返回 null。
 */
export function deriveCalloutVariant(raw: string): CalloutVariant | null {
  const m = raw.match(/^:::callout\s+(success|warning|error|info)\b/);
  return m ? (m[1] as CalloutVariant) : null;
}
