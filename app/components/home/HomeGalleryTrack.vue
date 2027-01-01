<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useDebounceFn, useEventListener } from "@vueuse/core";

import { useScrollRaf } from "~/composables/useScrollRaf";
import type { HomeContent } from "~/types/pages/homepage";

/**
 * 横向滚动画廊：把纵向滚动映射为卡片的横向位移。
 *
 * 结构：外层撑高（数屏），内层 sticky 钉在视口；滚动进度 → 轨道 translateX。
 * 宽屏下进度与位移线性对应；窄屏（< md）逐张吸附：每段行程先让当前卡片
 * 停在屏幕中央，再用剩余行程缓动到下一张；滚动停下且离最近一张的居中位
 * 还够远时，顺着滚动方向滑到前方那张（离居中已近就不动，免得和用户较劲；
 * 补的位移记为偏移，用户再次滚动时按帧衰减，不劫持页面滚动）。
 *
 * 标题、轨道、进度轨同在 max-w-6xl 容器内，各自用 px-5 对齐到同一内容边，
 * 所以第一张卡与章节标题左对齐、末张卡停在右内边距处，两端都不贴边。
 *
 * 几何全部用算术推导（卡宽/间距在 mount 时量一次），逐帧不碰 getBoundingClientRect，
 * 避免每帧回流；resize 时几何失效重算。
 */
const props = withDefaults(
  defineProps<{
    contents: HomeContent[];
    /** 减少动效时退化为普通横向滚动条 */
    reduced?: boolean;
    /** 章节标题 */
    heading?: string;
    /** 标题下的说明文字 */
    subtitle?: string;
    /** 锚点 id（供深链跳转） */
    anchor?: string;
  }>(),
  {
    reduced: false,
    heading: "最近写的",
    subtitle: "最近更新的几篇文章都在这里。",
    anchor: undefined,
  },
);

/** 窄屏逐张吸附的断点（与 Tailwind md 一致） */
const SNAP_BREAKPOINT = 768;
/** 每段行程里卡片停住（居中）的占比，其余行程缓动到下一张 */
const SNAP_HOLD = 0.42;
/** 停止滚动多久后视为「停下」，触发补位 */
const SNAP_IDLE_MS = 120;
/** 补位时长 */
const SNAP_TWEEN_MS = 240;
/** 停下时离最近一张的居中位至少这么远（占一张卡步长的比例）才补位；离居中已经近就不动 */
const SNAP_MIN_DISTANCE = 0.3;
/** 停下吸附补的位移在用户再次滚动后按帧衰减 */
const SNAP_OFFSET_DECAY = 0.7;
/** wheel 增量为「行」单位（deltaMode=1）时折算像素用的近似行高 */
const WHEEL_LINE_PX = 16;

const sectionRef = ref<HTMLElement | null>(null);
const containerRef = ref<HTMLElement | null>(null);
const viewportRef = ref<HTMLElement | null>(null);
const trackRef = ref<HTMLElement | null>(null);
const railRef = ref<HTMLElement | null>(null);
const leftFadeRef = ref<HTMLElement | null>(null);
const rightFadeRef = ref<HTMLElement | null>(null);

// —— 几何缓存 ——
let sectionTop = 0;
let sectionHeight = 0;
let cardCount = 0;
let cardWidth = 0;
let cardStep = 0;
let maxTranslate = 0;
/** 已施加到轨道的横向位移（反推轨道基准左缘时用来抵消） */
let lastTranslate = 0;
/** 上一帧滚动进度对应的位移（吸附 tween 期间不变，用来折算吸附偏移） */
let lastBase = 0;
/** 停下吸附补的位移，用户再次滚动时逐帧衰减回纯滚动映射 */
let snapOffset = 0;
/** 进行中的吸附 tween */
let snapRaf = 0;
/** 进行中的偏移衰减 */
let decayRaf = 0;
/** 最近一次滚动方向（1 向下 / -1 向上 / 0 未知），补位只顺着这个方向去前方那张 */
let scrollDir = 0;
let lastScrollY = -1;
/** 上一帧已写入的进度（-1 = 尚未写入） */
let lastP = -1;
/** 第一张卡的视口左坐标（未缩放，measure 时缓存） */
let firstLeft = 0;

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

const isSnapViewport = () => window.innerWidth < SNAP_BREAKPOINT;

const measure = () => {
  const section = sectionRef.value;
  const track = trackRef.value;
  const container = containerRef.value;
  if (!section || !track || !container) return;

  // 几何变了，进行中的吸附作废，回到纯滚动映射
  cancelSnap();
  stopDecay();
  snapOffset = 0;

  const rect = section.getBoundingClientRect();
  sectionTop = rect.top + window.scrollY;
  sectionHeight = rect.height;

  const cards = Array.from(track.querySelectorAll<HTMLElement>("[data-gallery-card]"));
  const first = cards[0];
  const second = cards[1];
  cardCount = cards.length;
  if (!first) return;

  cardWidth = first.offsetWidth;
  cardStep = second ? second.offsetLeft - first.offsetLeft : cardWidth;

  const trackStyle = getComputedStyle(track);
  const padLeft = Number.parseFloat(trackStyle.paddingLeft) || 0;
  const padRight = Number.parseFloat(trackStyle.paddingRight) || 0;

  // 轨道基准左缘：抵消已施加的横向位移，再加轨道左内边距
  const trackBaseLeft = track.getBoundingClientRect().left + lastTranslate;
  firstLeft = trackBaseLeft + padLeft;

  // 末张卡最终停在轨道右内边距处（与标题、进度轨的右缘一致）
  const containerRect = container.getBoundingClientRect();
  const contentRight = firstLeft + (cards.length - 1) * cardStep + cardWidth;
  maxTranslate = Math.max(0, contentRight - (containerRect.right - padRight));
};

const progressOf = (scrollY: number) => {
  // 内层 sticky 高度 = 视口高 - 顶部导航（80px）
  const travel = Math.max(sectionHeight - (window.innerHeight - 80), 1);
  return Math.min(Math.max((scrollY - sectionTop) / travel, 0), 1);
};

/** 第 index 张卡居中时轨道应有的位移 */
const centeredTranslate = (index: number) => firstLeft + index * cardStep + cardWidth / 2 - window.innerWidth / 2;

/** 滚动进度 → 轨道位移：宽屏线性；窄屏阶梯（停住 → 缓动到下一张） */
const translateOf = (p: number, snap: boolean) => {
  if (!snap) return p * maxTranslate;
  const steps = Math.max(cardCount - 1, 0);
  if (steps === 0) return centeredTranslate(0);
  const scaled = p * steps;
  const index = Math.min(Math.floor(scaled), steps - 1);
  const local = scaled - index;
  const t = local <= SNAP_HOLD ? 0 : easeInOutCubic((local - SNAP_HOLD) / (1 - SNAP_HOLD));
  return centeredTranslate(index) + cardStep * t;
};

/** 写入轨道位移、进度轨与两端渐隐 */
const render = (translate: number, p: number) => {
  const track = trackRef.value;
  if (!track) return;
  lastTranslate = translate;
  track.style.transform = `translate3d(${-translate.toFixed(2)}px, 0, 0)`;

  railRef.value?.style.setProperty("--gp", p.toFixed(4));

  // 两端渐隐按进度淡入淡出：起始时左侧没有卡片被裁 ⇒ 不需要渐隐（否则会吃掉卡片内容）
  if (leftFadeRef.value) leftFadeRef.value.style.opacity = Math.min(1, p * 8).toFixed(3);
  if (rightFadeRef.value) rightFadeRef.value.style.opacity = Math.min(1, (1 - p) * 8).toFixed(3);
};

const apply = (scrollY: number) => {
  const track = trackRef.value;
  if (!track || !sectionHeight) return;

  if (lastScrollY >= 0 && scrollY !== lastScrollY) scrollDir = scrollY > lastScrollY ? 1 : -1;
  lastScrollY = scrollY;

  // 用户重新滚动：进行中的吸附让位，已补的位移转为按帧衰减的偏移
  if (snapRaf) {
    cancelSnap();
    snapOffset = lastTranslate - lastBase;
  }
  if (snapOffset !== 0 && !decayRaf) startDecay();

  const p = progressOf(scrollY);

  // 章节不在视口内时轨道停在端点，无需逐帧重写
  const visible = scrollY + window.innerHeight > sectionTop && scrollY < sectionTop + sectionHeight;
  if (!visible && p === lastP) return;
  lastP = p;

  const snap = isSnapViewport();
  lastBase = translateOf(p, snap);
  if (!snap) snapOffset = 0;
  render(lastBase + snapOffset, p);
};

/** 停止滚动后离最近一张的居中位够远，才顺着滚动方向滑到前方那张；离居中已近则不动 */
const snapToResting = () => {
  if (props.reduced || !trackRef.value || !sectionHeight || !cardCount || !isSnapViewport()) return;

  const p = progressOf(window.scrollY);
  lastBase = translateOf(p, true);
  const steps = Math.max(cardCount - 1, 0);
  if (steps === 0) return;
  const position = (lastBase - centeredTranslate(0)) / cardStep;
  // 离最近一张的居中位不够远就不动
  if (Math.abs(position - Math.round(position)) < SNAP_MIN_DISTANCE) return;
  // 顺着最近一次滚动方向取前方那张（方向未知时退化为取最近一张）；ε 防止恰好居中时取到下一张
  const index =
    scrollDir > 0
      ? Math.min(Math.ceil(position - 1e-3), steps)
      : scrollDir < 0
        ? Math.max(Math.floor(position + 1e-3), 0)
        : Math.round(position);
  const target = centeredTranslate(index);
  if (Math.abs(target - lastTranslate) < 0.5) return;

  stopDecay();
  const from = lastTranslate;
  const startedAt = performance.now();
  const frame = (now: number) => {
    const t = Math.min((now - startedAt) / SNAP_TWEEN_MS, 1);
    render(from + (target - from) * easeOutCubic(t), p);
    if (t < 1) {
      snapRaf = requestAnimationFrame(frame);
    } else {
      snapRaf = 0;
      snapOffset = target - lastBase;
    }
  };
  snapRaf = requestAnimationFrame(frame);
};

const cancelSnap = () => {
  if (!snapRaf) return;
  cancelAnimationFrame(snapRaf);
  snapRaf = 0;
};

/** 补位被滚动打断后，剩余偏移按帧衰减到 0；不依赖后续是否还有滚动事件 */
const startDecay = () => {
  stopDecay();
  const frame = () => {
    snapOffset *= SNAP_OFFSET_DECAY;
    if (Math.abs(snapOffset) < 0.5) {
      snapOffset = 0;
      decayRaf = 0;
    } else {
      decayRaf = requestAnimationFrame(frame);
    }
    render(lastBase + snapOffset, lastP >= 0 ? lastP : progressOf(window.scrollY));
  };
  decayRaf = requestAnimationFrame(frame);
};

const stopDecay = () => {
  if (!decayRaf) return;
  cancelAnimationFrame(decayRaf);
  decayRaf = 0;
};

const settle = useDebounceFn(snapToResting, SNAP_IDLE_MS);

// 滚动调度：整站共享一条 scroll 监听 + 一条 rAF（见 useScrollRaf）
useScrollRaf(scrollY => {
  if (props.reduced) return;
  apply(scrollY);
  void settle();
});

onMounted(() => {
  if (props.reduced) return;
  measure();
  apply(window.scrollY);
});

/** 横向 wheel 折算成纵向滚动以复用滚动驱动；只拦截横向分量，普通纵滚放行不锁页面 */
const onHorizontalWheel = (event: WheelEvent) => {
  if (props.reduced) return;

  let delta = 0;
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) delta = event.deltaX;
  else if (event.shiftKey && event.deltaY !== 0) delta = event.deltaY;
  if (delta === 0) return;

  event.preventDefault();
  const pixels = event.deltaMode === 1 ? delta * WHEEL_LINE_PX : event.deltaMode === 2 ? delta * window.innerHeight : delta;
  window.scrollBy(0, pixels);
};

if (import.meta.client) {
  // non-passive wheel 只在真鼠标 / 触控板上需要；触屏走原生触摸滚动，挂了反而干扰滚动合成
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    useEventListener(viewportRef, "wheel", onHorizontalWheel, { passive: false });
  }
  useEventListener(
    window,
    "resize",
    useDebounceFn(() => {
      measure();
      apply(window.scrollY);
    }, 150),
    { passive: true },
  );
}

onBeforeUnmount(() => {
  cancelSnap();
  stopDecay();
});

const linkOf = (content: HomeContent) => `/content/${content.categories?.[0]?.slug || "content"}/${content.slug || content.cid}`;
</script>

<template>
  <div :id="anchor" ref="sectionRef" v-scroll-reveal.no-transform class="relative" :class="reduced ? '' : 'h-[300vh]'">
    <div class="flex flex-col justify-center overflow-hidden" :class="reduced ? 'gap-6' : 'sticky top-20 h-[calc(100svh-5rem)]'">
      <!-- 标题 / 轨道 / 进度轨 同一容器：左右边与其它章节严格对齐。
           容器本身不带内边距，内边距下放到各块 ⇒ 卡片的裁切窗口正好等于容器边界，
           两端的渐隐落在「卡片之外」的一小段里，不会盖住卡片内容 -->
      <div ref="containerRef" class="mx-auto w-full" :class="reduced ? 'max-w-none' : 'max-w-6xl'">
        <div class="flex items-end justify-between gap-6 px-5">
          <div>
            <p class="flex items-center gap-2 text-[0.7rem] font-medium tracking-[0.28em] text-blue-600 uppercase dark:text-blue-400">
              <span class="pixel-blocks" aria-hidden="true"><i /><i /><i /></span>
              RECENTLY
            </p>
            <h2 class="mt-2 text-3xl font-black tracking-tight text-slate-900 md:text-[2.4rem] dark:text-white">
              {{ heading }}
            </h2>
            <p
              v-if="subtitle"
              class="mt-2 max-w-xl text-sm leading-relaxed text-slate-500 dark:text-slate-400 [@media(max-height:560px)]:hidden"
            >
              {{ subtitle }}
            </p>
          </div>
          <NuxtLink
            to="/archiving"
            :prefetch-on="{ visibility: false, interaction: true }"
            class="inline-flex shrink-0 items-center gap-1 text-sm text-blue-600 transition-colors hover:underline dark:text-blue-400"
          >
            阅读全部文章
            <Icon name="ri:arrow-right-line" class="size-4" />
          </NuxtLink>
        </div>

        <!-- 轨道：裁在容器边界内，两端各留一段渐隐，卡片不会硬切在屏幕上。
             减少动效时退化为原生横向滚动，窄屏靠 scroll-snap 逐张居中 -->
        <!-- 矮视口缩小卡片与间距：粘性区高度固定为 100svh-80px 且 overflow-hidden，否则标题与进度轨会被裁掉 -->
        <div class="relative mt-8 [@media(max-height:600px)]:mt-5">
          <div ref="viewportRef" :class="reduced ? 'snap-x snap-mandatory overflow-x-auto pb-4 md:snap-none' : 'overflow-hidden'">
            <div ref="trackRef" class="flex w-max gap-5 px-5 pb-1 will-change-transform">
              <div
                v-for="content in contents"
                :key="content.cid"
                data-gallery-card
                class="w-[78vw] max-w-100 shrink-0 snap-center [@media(max-height:600px)]:max-w-80 [@media(max-height:480px)]:max-w-64"
              >
                <HomeContentCard
                  :content="content"
                  :link="linkOf(content)"
                  :show-category="true"
                  :show-tags="true"
                  sizes="(max-width: 512px) 78vw, 400px"
                />
              </div>
            </div>
          </div>

          <!-- 左右渐隐用页面底色渐变；透明度由滚动进度驱动 —— 该端没有卡片被裁时不渐隐，免得吃掉卡片内容 -->
          <template v-if="!reduced">
            <div
              ref="leftFadeRef"
              class="pointer-events-none absolute inset-y-0 left-0 w-4 bg-linear-to-r from-white to-transparent opacity-0 dark:from-slate-950"
            />
            <div
              ref="rightFadeRef"
              class="pointer-events-none absolute inset-y-0 right-0 w-4 bg-linear-to-l from-white to-transparent dark:from-slate-950"
            />
          </template>
        </div>

        <!-- 进度轨 -->
        <div v-if="!reduced" class="mt-8 px-5 [@media(max-height:600px)]:mt-5">
          <div class="h-px w-full bg-slate-200 dark:bg-gray-700">
            <div ref="railRef" class="h-px w-full origin-left bg-blue-600 dark:bg-blue-400" style="transform: scaleX(var(--gp, 0))" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
