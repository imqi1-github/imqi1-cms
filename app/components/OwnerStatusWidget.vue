<script setup lang="ts">
import type { ComponentPublicInstance } from "vue";

import { marqueeCycleMs, OWNER_STATE_LABELS } from "#shared/constants";
import { formatVisitorText } from "#shared/realtime";
import type { StatusMarqueeMetric, StatusSlide, StatusSlideKey } from "~/types/components/owner-status";

const { owner: status, visitors } = useRealtimeStatus();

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
const detailText = computed(() => {
  if (!status.value) return "";
  if (!online.value) {
    return lastSeenText.value ? `站主不在线，最后在线${lastSeenText.value}` : "站主不在线";
  }
  return `站主${stateLabel.value} · ${segments.value.map(segment => segment.text).join(" + ")}`;
});

const visitorText = computed(() => (visitors.value && visitors.value.total > 0 ? formatVisitorText(visitors.value) : ""));

/** 站主状态与在线访客交替展示，任一时刻只亮一张；未配令牌时只剩访客这一张 */
const slides = computed<StatusSlide[]>(() => {
  const list: StatusSlide[] = [];
  if (status.value) list.push({ key: "owner" });
  if (visitorText.value) list.push({ key: "visitors" });
  return list;
});
const hasVisitorSlide = computed(() => slides.value.length > 1);
const activeKey = ref<StatusSlideKey>("owner");
const activeLabel = computed(() => (activeKey.value === "visitors" ? "在线访客" : "站主状态"));
const activeDetail = computed(() => (activeKey.value === "visitors" ? visitorText.value : detailText.value));

const dotOnline = computed(() => (activeKey.value === "visitors" ? true : online.value));
const dotClass = computed(() => {
  if (activeKey.value === "visitors") return "bg-sky-500";
  if (!online.value) return "bg-slate-400 dark:bg-slate-500";
  if (status.value?.state === "busy") return "bg-amber-500";
  if (status.value?.state === "away") return "bg-slate-400";
  return "bg-emerald-500";
});
const dotPingClass = computed(() => (activeKey.value === "visitors" ? "bg-sky-400" : "bg-emerald-400"));

// 横向跑马灯：单行视口装不下时往返滚动；滚完一轮后与另一张幻灯片交叉淡入淡出
const STATIC_DWELL_MS = 6000;
// 滚完一轮先停在起点，避免刚停下就切走
const MARQUEE_PAUSE_MS = 2500;
// 胶囊最大宽度 w-40 与边框、内边距、间距、呼吸点的合计宽度
const CAPSULE_MAX_WIDTH = 160;
const CAPSULE_CHROME_WIDTH = 36;

function emptyMetric(): StatusMarqueeMetric {
  return { overflowing: false, distance: 0, contentWidth: 0 };
}

const viewports = ref<Partial<Record<StatusSlideKey, HTMLElement | null>>>({});
const metrics = reactive<Record<StatusSlideKey, StatusMarqueeMetric>>({
  owner: emptyMetric(),
  visitors: emptyMetric(),
});
const capsuleMaxWidth = ref(CAPSULE_MAX_WIDTH);
let marqueeObserver: ResizeObserver | null = null;

function measureSlide(key: StatusSlideKey) {
  const viewport = viewports.value[key];
  const content = viewport?.firstElementChild as HTMLElement | null;
  const metric = metrics[key];
  if (!viewport || !content) {
    Object.assign(metric, emptyMetric());
    return;
  }
  // 按 max-width 算文字区，避免胶囊按当前文案收窄后把另一张的溢出距离算大
  const capsule = viewport.closest<HTMLElement>("[data-status-capsule]");
  const maxWidth = capsule ? Number.parseFloat(getComputedStyle(capsule).maxWidth) : Number.NaN;
  if (Number.isFinite(maxWidth) && maxWidth > 0) capsuleMaxWidth.value = maxWidth;
  const contentWidth = content.offsetWidth;
  const textMax = capsuleMaxWidth.value - CAPSULE_CHROME_WIDTH;
  metric.contentWidth = contentWidth;
  metric.overflowing = contentWidth > textMax + 1;
  metric.distance = Math.max(0, contentWidth - textMax);
}

/** 两张幻灯片时按当前内容收窄胶囊；短文案不再在右侧留白 */
const capsuleStyle = computed(() => {
  if (!hasVisitorSlide.value) return undefined;
  const contentWidth = metrics[activeKey.value].contentWidth;
  if (!contentWidth) return undefined;
  const width = Math.min(capsuleMaxWidth.value, Math.ceil(contentWidth + CAPSULE_CHROME_WIDTH));
  return { width: `${width}px` };
});

/** 两张幻灯片共用同一个滚动周期，避免短文本几秒就滚完显得过快 */
const sharedCycleMs = computed(() => {
  const distance = Math.max(metrics.owner.distance, metrics.visitors.distance);
  if (distance <= 1) return 0;
  const cycle = marqueeCycleMs(distance);
  return cycle;
});

function setViewport(key: StatusSlideKey, el: Element | ComponentPublicInstance | null) {
  const element = el instanceof HTMLElement ? el : null;
  const previous = viewports.value[key];
  viewports.value[key] = element;
  if (marqueeObserver && previous && previous !== element) {
    marqueeObserver.unobserve(previous);
    if (previous.firstElementChild) marqueeObserver.unobserve(previous.firstElementChild);
  }
  if (element && marqueeObserver) {
    marqueeObserver.observe(element);
    if (element.firstElementChild) marqueeObserver.observe(element.firstElementChild);
  }
  void nextTick(() => measureSlide(key));
}

function marqueeStyle(key: StatusSlideKey) {
  const metric = metrics[key];
  if (!metric.overflowing || !sharedCycleMs.value) return undefined;
  return {
    "--status-marquee-distance": `-${metric.distance}px`,
    "--status-marquee-duration": `${sharedCycleMs.value}ms`,
  };
}

function marqueeActive(key: StatusSlideKey) {
  return activeKey.value === key && metrics[key].overflowing;
}

let dwellTimer: ReturnType<typeof setTimeout> | null = null;
let started = false;

function clearDwell() {
  if (dwellTimer) clearTimeout(dwellTimer);
  dwellTimer = null;
}

// 用定时器切页而不是 animationiteration：活动文案（窗口标题）频繁变化会重置动画，导致迟迟不切
function scheduleDwell() {
  clearDwell();
  if (slides.value.length < 2) return;
  const metric = metrics[activeKey.value];
  // 不溢出的停固定时长；溢出的滚完一整轮后再多停一会儿
  dwellTimer = setTimeout(switchSlide, metric.overflowing ? sharedCycleMs.value + MARQUEE_PAUSE_MS : STATIC_DWELL_MS);
}

function switchSlide() {
  const list = slides.value;
  if (list.length < 2) return;
  const index = list.findIndex(slide => slide.key === activeKey.value);
  activeKey.value = list[(index + 1) % list.length]?.key ?? "owner";
  scheduleDwell();
}

// 只看幻灯片种类有没有变化；状态每秒/每 15 秒刷新时不能重置停留计时
const slideKeys = computed(() => slides.value.map(slide => slide.key).join(","));

watch(
  slideKeys,
  () => {
    const list = slides.value;
    if (!list.some(slide => slide.key === activeKey.value)) {
      // 只用访客一张时没有 owner 可退回，落到第一张存在的幻灯片
      activeKey.value = list[0]?.key ?? "owner";
    }
    if (import.meta.client && started) scheduleDwell();
  },
  { immediate: true },
);

// 文案变化只重新测量，不重置停留计时
watch([online, visitorText, detailText], () => {
  void nextTick(() => {
    measureSlide("owner");
    measureSlide("visitors");
  });
});

// 当前这张从放得下变成溢出时，按滚动周期重排停留时间
watch(
  () => metrics[activeKey.value].overflowing,
  (now, before) => {
    if (now !== before && import.meta.client && started) scheduleDwell();
  },
);

onMounted(() => {
  marqueeObserver = new ResizeObserver(entries => {
    const keys = new Set<StatusSlideKey>();
    for (const entry of entries) {
      const key = (entry.target.parentElement?.dataset.slideKey ?? (entry.target as HTMLElement).dataset.slideKey) as
        StatusSlideKey | undefined;
      if (key === "owner" || key === "visitors") keys.add(key);
    }
    keys.forEach(measureSlide);
  });
  for (const key of ["owner", "visitors"] as const) {
    const element = viewports.value[key];
    if (!element) continue;
    marqueeObserver.observe(element);
    if (element.firstElementChild) marqueeObserver.observe(element.firstElementChild);
  }
  measureSlide("owner");
  measureSlide("visitors");
  started = true;
  scheduleDwell();
});

onUnmounted(() => {
  clearDwell();
  marqueeObserver?.disconnect();
});
</script>

<template>
  <div
    v-if="status || visitorText"
    data-status-capsule
    data-glow="solid-pill"
    class="group relative flex h-7.5 max-w-40 items-center gap-2 overflow-hidden rounded-full border border-gray-200 bg-white py-0.75 pr-2 pl-2.5 text-xs transition-[width] duration-500 ease-out max-md:max-w-36 dark:border-gray-700 dark:bg-slate-800"
    :class="hasVisitorSlide ? 'w-40 max-md:w-36' : ''"
    :style="capsuleStyle"
    role="status"
    :aria-label="activeDetail"
  >
    <span class="relative h-4 min-w-0 flex-1 font-medium text-gray-900 dark:text-gray-100">
      <!-- 站主状态 -->
      <span class="status-slide" :class="{ 'is-active': activeKey === 'owner' }" :aria-hidden="activeKey !== 'owner'">
        <span
          v-if="online"
          :ref="el => setViewport('owner', el)"
          data-slide-key="owner"
          class="relative h-4 min-w-0 flex-1 overflow-hidden"
        >
          <span
            class="inline-block whitespace-nowrap leading-4"
            :class="{ 'status-marquee': marqueeActive('owner') }"
            :style="marqueeStyle('owner')"
          >
            <template v-for="(segment, index) in segments" :key="`${segment.text}-${index}`">
              <span v-if="index" class="mx-0.5 text-gray-400 dark:text-gray-500">+</span>
              <Icon
                v-if="segment.icon"
                :name="segment.icon"
                class="relative -top-0.5 mr-0.5 inline-block size-3.5 align-middle"
                aria-hidden="true"
              />
              <span>{{ segment.text }}</span>
            </template>
          </span>
        </span>
        <span
          v-else
          :ref="el => setViewport('owner', el)"
          data-slide-key="owner"
          class="relative flex h-4 min-w-0 flex-1 items-center overflow-hidden"
        >
          <span class="inline-block whitespace-nowrap leading-4">
            <span>离线</span>
            <span v-if="lastSeenText" class="text-gray-400 dark:text-gray-500"> · {{ lastSeenText }}</span>
          </span>
        </span>
      </span>
      <!-- 在线访客：城市与人数的聚合 -->
      <span
        v-if="visitorText"
        class="status-slide"
        :class="{ 'is-active': activeKey === 'visitors' }"
        :aria-hidden="activeKey !== 'visitors'"
      >
        <span :ref="el => setViewport('visitors', el)" data-slide-key="visitors" class="relative h-4 min-w-0 flex-1 overflow-hidden">
          <span
            class="inline-block whitespace-nowrap leading-4"
            :class="{ 'status-marquee': marqueeActive('visitors') }"
            :style="marqueeStyle('visitors')"
          >
            <Icon name="ri:map-pin-2-line" class="relative -top-0.5 mr-0.5 inline-block size-3.5 align-middle" aria-hidden="true" />
            <span>{{ visitorText }}</span>
          </span>
        </span>
      </span>
    </span>
    <span class="relative flex size-2 shrink-0">
      <span v-if="dotOnline" class="absolute inline-flex size-full animate-ping rounded-full opacity-60" :class="dotPingClass" />
      <span class="relative inline-flex size-2 rounded-full transition-colors duration-300" :class="dotClass" />
    </span>
    <!-- 悬浮覆盖层：说明这张幻灯片的用途，交互与音乐胶囊一致 -->
    <span
      class="absolute inset-0 z-2 flex items-center justify-center bg-blue-600 text-xs text-white opacity-0 transition-opacity duration-150 ease-in-out group-hover:opacity-100"
    >
      {{ activeLabel }}
    </span>
  </div>
</template>

<style scoped>
/* glow 的通用 transition 会压掉 transition-[width]，这里把宽度动画与颜色过渡合并声明 */
[data-status-capsule] {
  transition:
    width 0.5s ease-out,
    border-color 0.28s ease,
    background-color 0.28s ease,
    color 0.28s ease;
}

/* 两张幻灯片叠在同一条胶囊里，切换时交叉淡入淡出 */
.status-slide {
  position: absolute;
  inset: 0;
  display: flex;
  min-width: 0;
  align-items: center;
  opacity: 0;
  transition: opacity 360ms ease-in-out;
}

/* 当前页留在文档流里撑开胶囊宽度，淡出页绝对定位叠在上层 */
.status-slide.is-active {
  position: relative;
  inset: auto;
  opacity: 1;
}

/* 左端停留 → 匀速滚到右端 → 硬停 → 匀速回到左端 */
.status-marquee {
  animation: status-marquee-scroll var(--status-marquee-duration, 8s) linear infinite;
}

@keyframes status-marquee-scroll {
  0%,
  20% {
    transform: translateX(0);
  }
  50%,
  70% {
    transform: translateX(var(--status-marquee-distance, 0px));
  }
  100% {
    transform: translateX(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .status-marquee {
    animation: none;
  }
}
</style>
