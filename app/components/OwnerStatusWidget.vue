<script setup lang="ts">
import { OWNER_STATE_LABELS } from "#shared/constants";
import type { PublicOwnerStatus } from "#shared/owner";
import type { OwnerStatusResponse } from "~/types/apis/owner";

const STATUS_POLL_MS = 30_000;

const status = ref<PublicOwnerStatus | null>(null);
let statusTimer: ReturnType<typeof setInterval> | null = null;
let statusInFlight = false;

const online = computed(() => !!status.value?.online);
const activityText = computed(() => {
  const s = status.value;
  return s?.online ? s.activity || "At Desk" : "";
});
/** 离线时展示最后心跳时间，让访客知道站主多久前还在线 */
const lastSeenText = computed(() => {
  const s = status.value;
  if (!s || s.online || !s.lastSeenAt) return "";
  return formatRelativeTime(s.lastSeenAt);
});
const ACTIVITY_ICONS: Record<string, string> = {
  Coding: "ri:code-s-slash-line",
  Writing: "ri:quill-pen-line",
  Editing: "ri:image-line",
  Musicing: "ri:music-2-line",
  Chatting: "ri:chat-3-line",
  Browsing: "ri:global-line",
  Watching: "ri:play-circle-line",
  Gaming: "ri:gamepad-line",
  Resting: "ri:cup-line",
  Away: "ri:moon-line",
  Busy: "ri:time-line",
  "At Desk": "ri:computer-line",
};
/** 兜底活动词在前台显示为中文；活动分类词保持原样（有详情时只出图标） */
const FALLBACK_ACTIVITY_LABELS: Record<string, string> = {
  "At Desk": "在电脑前",
  Away: "空闲",
  Busy: "忙碌",
};
/** 详细活动形如 "Coding · 文件名 - 应用"：分类只出图标，文字只留详情 */
const segments = computed(() =>
  activityText.value
    .split(/\s*\+\s*/)
    .filter(Boolean)
    .map(part => {
      // 只按第一个分隔符拆分，详情里再出现 " · " 时不能被截掉
      const separator = part.indexOf(" · ");
      const category = separator >= 0 ? part.slice(0, separator) : part;
      const detail = separator >= 0 ? part.slice(separator + 3) : "";
      return { text: detail || FALLBACK_ACTIVITY_LABELS[category] || category, icon: ACTIVITY_ICONS[category] ?? null };
    }),
);
const stateLabel = computed(() => (status.value ? OWNER_STATE_LABELS[status.value.state] : "离线"));
const dotClass = computed(() => {
  if (!online.value) return "bg-slate-400 dark:bg-slate-500";
  if (status.value?.state === "busy") return "bg-amber-500";
  if (status.value?.state === "away") return "bg-slate-400";
  return "bg-emerald-500";
});
// 横向跑马灯：单行视口装不下时，整段文字左右往复滚动
const MARQUEE_SPEED_PX_PER_SEC = 45;
const marqueeViewport = ref<HTMLElement | null>(null);
const isOverflowing = ref(false);
const marqueeDistance = ref(0);
const marqueeDurationMs = ref(0);
let marqueeObserver: ResizeObserver | null = null;

function measureMarqueeOverflow() {
  const viewport = marqueeViewport.value;
  const content = viewport?.firstElementChild as HTMLElement | null;
  if (!viewport || !content) {
    isOverflowing.value = false;
    return;
  }
  const distance = Math.max(0, content.offsetWidth - viewport.clientWidth);
  isOverflowing.value = distance > 1;
  marqueeDistance.value = distance;
  // 单程占周期 30%，按距离折算总时长，保证不同长度文本滚动速度一致
  marqueeDurationMs.value = Math.round((distance / MARQUEE_SPEED_PX_PER_SEC / 0.3) * 1000);
}

function observeMarquee() {
  marqueeObserver?.disconnect();
  const viewport = marqueeViewport.value;
  if (!viewport) {
    isOverflowing.value = false;
    return;
  }
  marqueeObserver = new ResizeObserver(measureMarqueeOverflow);
  marqueeObserver.observe(viewport);
  const content = viewport.firstElementChild;
  if (content) marqueeObserver.observe(content);
  measureMarqueeOverflow();
}

watch(marqueeViewport, observeMarquee, { flush: "post" });

const detailText = computed(() => {
  if (!status.value) return "";
  if (!online.value) {
    return lastSeenText.value ? `站主不在线，最后在线${lastSeenText.value}` : "站主不在线";
  }
  return `站主${stateLabel.value} · ${segments.value.map(segment => segment.text).join(" + ")}`;
});

async function refreshStatus() {
  if (statusInFlight || document.visibilityState === "hidden") return;
  statusInFlight = true;
  try {
    const res = await $fetch<OwnerStatusResponse>("/api/owner/status");
    status.value = res.data;
  } catch {
    // 公开状态接口失败不打扰访客，保持上次展示
  } finally {
    statusInFlight = false;
  }
}

function onVisibilityChange() {
  if (document.visibilityState === "visible") void refreshStatus();
}

onMounted(() => {
  void refreshStatus();
  statusTimer = setInterval(() => void refreshStatus(), STATUS_POLL_MS);
  document.addEventListener("visibilitychange", onVisibilityChange);
});

onUnmounted(() => {
  if (statusTimer) clearInterval(statusTimer);
  marqueeObserver?.disconnect();
  document.removeEventListener("visibilitychange", onVisibilityChange);
});
</script>

<template>
  <div
    v-if="status"
    class="group relative flex h-7.5 max-w-60 items-center gap-2 overflow-hidden rounded-full border border-gray-200 bg-white py-0.75 pr-2.5 pl-2 text-xs max-md:max-w-48 dark:border-gray-700 dark:bg-slate-800"
    role="status"
    :aria-label="detailText"
  >
    <span class="relative flex size-2 shrink-0">
      <span v-if="online" class="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
      <span class="relative inline-flex size-2 rounded-full" :class="dotClass" />
    </span>
    <span class="flex min-w-0 flex-1 items-center gap-1 font-medium text-gray-900 dark:text-gray-100">
      <!-- 单行视口：溢出时整段文字横向跑马灯 -->
      <span v-if="online" ref="marqueeViewport" class="relative h-4 min-w-0 flex-1 overflow-hidden">
        <span
          class="inline-block whitespace-nowrap leading-4"
          :class="{ 'owner-marquee': isOverflowing }"
          :style="
            isOverflowing
              ? {
                  '--owner-marquee-distance': `-${marqueeDistance}px`,
                  '--owner-marquee-duration': `${marqueeDurationMs}ms`,
                }
              : undefined
          ">
          <template v-for="(segment, index) in segments" :key="`${segment.text}-${index}`">
            <span v-if="index" class="mx-0.5 text-gray-400 dark:text-gray-500">+</span>
            <Icon
              v-if="segment.icon"
              :name="segment.icon"
              class="relative -top-0.5 mr-0.5 inline-block size-3.5 align-middle"
              aria-hidden="true" />
            <span>{{ segment.text }}</span>
          </template>
        </span>
      </span>
      <template v-else>
        <span class="shrink-0">离线</span>
        <span v-if="lastSeenText" class="min-w-0 truncate text-gray-400 dark:text-gray-500"
          >· 最后在线 {{ lastSeenText }}</span
        >
      </template>
    </span>
    <!-- 悬浮覆盖层：说明这颗胶囊的用途，交互与音乐胶囊一致 -->
    <span
      class="absolute inset-0 z-2 flex items-center justify-center bg-blue-600 text-xs text-white opacity-0 transition-opacity duration-150 ease-in-out group-hover:opacity-100">
      站主状态
    </span>
  </div>
</template>

<style scoped>
/* 左端停留 → 匀速滚到右端 → 硬停 → 匀速回到左端 */
.owner-marquee {
  animation: owner-marquee-scroll var(--owner-marquee-duration, 8s) linear infinite;
}

@keyframes owner-marquee-scroll {
  0%,
  20% {
    transform: translateX(0);
  }
  50%,
  70% {
    transform: translateX(var(--owner-marquee-distance, 0px));
  }
  100% {
    transform: translateX(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .owner-marquee {
    animation: none;
  }
}
</style>
