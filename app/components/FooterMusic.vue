<script setup lang="ts">
import { onBeforeUnmount, onMounted } from "vue";

// 使用全局站点设置
const { siteSettings } = useSiteSettings();
const settings = computed(() => siteSettings.value);

// 地图中心页：毛玻璃浮于地图之上，无阴影；非地图页保持原白卡样式
const route = useRoute();
const isTravelPage = computed(() => route.path === "/map");
const btnShell = computed(() =>
  isTravelPage.value
    ? "border-transparent bg-linear-to-b from-white/60 to-white/85 dark:from-black/60 dark:to-black/85 backdrop-blur-[20px]"
    : "border border-gray-200 dark:border-gray-700 bg-white dark:bg-slate-800",
);

// 解析音乐播放列表 ID
// DB 未配置 musicPlaylistId → playlistConfig 为 null，模板整段不渲染、不调 initPlayer
const playlistConfig = computed(() => {
  const config = settings.value?.musicPlaylistId;
  if (!config) return null;
  const [id = "", server = "netease"] = config.split("||").map((s: string) => s.trim());
  if (!id) return null;
  return { id, server };
});

// 使用全局音频播放器状态
const { currentSong, isPlaying, isLoaded, isDisabled, progress, initPlayer, togglePlay, cleanup, playbackFailureCount, maxFailureCount } =
  useAudioPlayer();

// 歌名跑马灯：与站主状态/在线人数胶囊同款——单行装不下时往返滚动
const MARQUEE_SPEED_PX_PER_SEC = 36;
const MARQUEE_MIN_CYCLE_MS = 8000;
const MARQUEE_MAX_CYCLE_MS = 24_000;

const titleViewport = ref<HTMLElement | null>(null);
const titleDistance = ref(0);
const titleOverflowing = computed(() => titleDistance.value > 1);
let marqueeObserver: ResizeObserver | null = null;

function measureTitle() {
  const viewport = titleViewport.value;
  const content = viewport?.firstElementChild as HTMLElement | null;
  if (!viewport || !content) {
    titleDistance.value = 0;
    return;
  }
  // 用 getBoundingClientRect 取亚像素宽度，offsetWidth 取整会把末尾字符裁掉零点几像素
  titleDistance.value = Math.max(0, content.getBoundingClientRect().width - viewport.getBoundingClientRect().width);
}

// 0.3 = 单程滚动占整个周期的比例（keyframes 里 20%→50% 与 70%→100%）
const marqueeStyle = computed(() => {
  if (!titleOverflowing.value) return undefined;
  const cycle = Math.round((titleDistance.value / MARQUEE_SPEED_PX_PER_SEC / 0.3) * 1000);
  return {
    "--music-marquee-distance": `-${titleDistance.value}px`,
    "--music-marquee-duration": `${Math.min(MARQUEE_MAX_CYCLE_MS, Math.max(MARQUEE_MIN_CYCLE_MS, cycle))}ms`,
  };
});

// 胶囊随歌名/重试徽标出现而挂载卸载，observer 跟着视口走
watch(titleViewport, (el, prev) => {
  if (prev) {
    marqueeObserver?.unobserve(prev);
    if (prev.firstElementChild) marqueeObserver?.unobserve(prev.firstElementChild);
  }
  if (!el) return;
  marqueeObserver ??= new ResizeObserver(measureTitle);
  marqueeObserver.observe(el);
  if (el.firstElementChild) marqueeObserver.observe(el.firstElementChild);
  void nextTick(measureTitle);
});

watch(
  () => currentSong.value?.name,
  () => void nextTick(measureTitle),
);

// 初始化播放器（只执行一次）：延迟到空闲时段，不抢首页加载关键路径。
// 先用 setTimeout 让出英雄区渐入/字体稳定窗口，再交给 requestIdleCallback 等空闲
// 时段拉取歌单并创建 Audio；不支持 rIC 的浏览器回退到固定延时。
onMounted(() => {
  if (!playlistConfig.value) return;
  const MIN_DELAY = 1200;
  const start = () => initPlayer(playlistConfig.value!);
  if (typeof requestIdleCallback === "function") {
    setTimeout(() => requestIdleCallback(start), MIN_DELAY);
  } else {
    setTimeout(start, MIN_DELAY);
  }
});

// 页脚卸载时释放全局音频：停止播放、解绑监听、注销播放器管理器、复位单例
// （否则 SPA 导航/页脚移除后，模块级 audio 仍持续播放并留在播放器管理器）。
onBeforeUnmount(() => {
  marqueeObserver?.disconnect();
  marqueeObserver = null;
  cleanup();
});
</script>

<template>
  <template v-if="playlistConfig">
    <button
      v-if="isLoaded && currentSong"
      class="group relative flex items-center gap-2 rounded-full py-0.75 pr-0.75 pl-2 cursor-pointer transition-all duration-300 overflow-hidden max-w-36 h-7.5"
      :class="btnShell"
      @click="togglePlay"
    >
      <!-- 进度条背景（暂停时也保留，仅停在当前进度） -->
      <span
        class="absolute inset-y-0 left-0 bg-linear-to-r from-blue-500 to-purple-500 opacity-15 transition-all duration-300"
        :style="{ width: `${progress}%` }"
      />

      <!-- 歌曲名称：溢出时跑马灯往返滚动。视口须是 flex 容器：否则 16px 高的 overflow-hidden
           会被继承来的 16px 字号撑出行盒，按基线对齐后把文字上下沿裁掉 -->
      <span ref="titleViewport" class="relative z-1 flex h-4 min-w-0 flex-1 items-center overflow-hidden">
        <span
          class="inline-block shrink-0 text-xs font-medium leading-4 text-gray-900 whitespace-nowrap dark:text-gray-100"
          :class="{ 'music-marquee': titleOverflowing }"
          :style="marqueeStyle"
        >
          {{ currentSong.name }}
        </span>
      </span>

      <!-- 重试失败徽标：显示最近连续失败次数（达到上限时整颗胶囊会被隐藏） -->
      <span
        v-if="playbackFailureCount > 0"
        class="relative z-1 shrink-0 whitespace-nowrap rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] leading-none font-medium text-white"
      >
        重试 {{ playbackFailureCount }}/{{ maxFailureCount }}
      </span>

      <!-- 封面图（播放时旋转）：aspect-square 在图片加载前就占住宽度，
           否则视口先按无图宽度测量、滚动距离偏小，图片晚到时会停在半截 -->
      <img
        :src="currentSong.pic"
        alt=""
        class="spin-slow relative z-1 aspect-square h-full shrink-0 rounded-full object-cover bg-gray-100 dark:bg-gray-700"
        :style="{ 'animation-play-state': isPlaying ? 'running' : 'paused' }"
        loading="lazy"
      />

      <span
        class="absolute inset-0 text-xs text-white bg-blue-600 z-2 flex items-center justify-center opacity-0 group-hover:opacity-100 duration-150 ease-in-out"
      >
        {{ isPlaying ? "暂停播放" : "开始播放" }}
      </span>
    </button>

    <!-- 播放器初始化前占位：歌单拉取/建 Audio 未完成时不显示空白，先给一个加载态。
         initPlayer 延迟到空闲时段（rIC + 1200ms），故首屏停留约 1-2s，占位避免按钮位空缺。
         注意：播放器被连续失败停用（isDisabled）后不渲染任何占位，直接隐藏整颗胶囊，避免与加载态冲突。 -->
    <div v-else-if="!isDisabled" class="flex items-center gap-2 rounded-full py-0.75 pr-0.75 pl-2 max-w-36 h-7.5" :class="btnShell">
      <span class="relative z-1 min-w-0 flex-1">
        <span class="block text-xs text-gray-400 dark:text-gray-500 whitespace-nowrap overflow-hidden text-ellipsis"> 音乐加载中 </span>
      </span>
      <span class="relative z-1 flex aspect-square h-full shrink-0 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700">
        <Icon name="lucide:loader-2" class="size-3.5 animate-spin text-gray-400 dark:text-gray-500" mode="svg" />
      </span>
    </div>
  </template>
</template>

<style scoped>
/* 封面旋转动画 */
@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.spin-slow {
  animation: spin 16s linear infinite paused;
}

/* 左端停留 → 匀速滚到右端 → 硬停 → 匀速回到左端（与站主状态胶囊同款） */
.music-marquee {
  animation: music-marquee-scroll var(--music-marquee-duration, 8s) linear infinite;
}

@keyframes music-marquee-scroll {
  0%,
  20% {
    transform: translateX(0);
  }
  50%,
  70% {
    transform: translateX(var(--music-marquee-distance, 0px));
  }
  100% {
    transform: translateX(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .music-marquee {
    animation: none;
  }
}
</style>
