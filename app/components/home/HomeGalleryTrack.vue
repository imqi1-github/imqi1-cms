<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useDebounceFn, useEventListener } from "@vueuse/core";

import { useScrollRaf } from "~/composables/useScrollRaf";
import type { HomeContent } from "~/types/pages/homepage";

/**
 * 横向滚动画廊：把纵向滚动映射为卡片的横向位移。
 *
 * 结构：外层撑高（数屏），内层 sticky 钉在视口；滚动进度 → 轨道 translateX。
 * 卡片随「离视口中心的距离」做轻微 rotateY，形成穿行感（不做缩放：
 * 缩放以中心为原点会把卡片从两侧往里收，与标题/进度轨对不齐）。
 *
 * 轨道左右留白用 max() + calc() 对齐到正文容器（max-w-6xl）的内容边，
 * 所以第一张卡与章节标题左对齐、末张卡停在右内边距处，两端都不贴边。
 *
 * 几何全部用算术推导（卡宽/间距在 mount 时量一次），逐帧不碰 getBoundingClientRect，
 * 避免每帧回流；resize 时几何失效重算。
 */
const props = withDefaults(
  defineProps<{
    contents: HomeContent[];
    /** 用户要求减少动效 → 退化为普通横向滚动条 */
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

const sectionRef = ref<HTMLElement | null>(null);
const containerRef = ref<HTMLElement | null>(null);
const trackRef = ref<HTMLElement | null>(null);
const railRef = ref<HTMLElement | null>(null);
const leftFadeRef = ref<HTMLElement | null>(null);
const rightFadeRef = ref<HTMLElement | null>(null);

// —— 几何缓存 ——
let sectionTop = 0;
let sectionHeight = 0;
let cardWidth = 0;
let cardStep = 0;
let maxTranslate = 0;
/** 已施加到轨道的横向位移（反推轨道基准左缘时用来抵消） */
let lastTranslate = 0;
/** 上一帧已写入的进度（-1 = 尚未写入） */
let lastP = -1;
/** 第一张卡的视口左坐标（未缩放，measure 时缓存） */
let firstLeft = 0;

const measure = () => {
  const section = sectionRef.value;
  const track = trackRef.value;
  const container = containerRef.value;
  if (!section || !track || !container) return;

  const rect = section.getBoundingClientRect();
  sectionTop = rect.top + window.scrollY;
  sectionHeight = rect.height;

  const cards = Array.from(track.querySelectorAll<HTMLElement>("[data-gallery-card]"));
  const first = cards[0];
  const second = cards[1];
  if (!first) return;

  // 卡片有 rotateY 变换 ⇒ getBoundingClientRect 量到的是变换后的尺寸，
  // 布局尺寸要用 offsetWidth / offsetLeft（不受 transform 影响）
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

const apply = (scrollY: number) => {
  const track = trackRef.value;
  if (!track || !sectionHeight) return;

  // 内层 sticky 高度 = 视口高 - 顶部导航（80px）
  const travel = Math.max(sectionHeight - (window.innerHeight - 80), 1);
  let p = (scrollY - sectionTop) / travel;
  if (p < 0) p = 0;
  else if (p > 1) p = 1;

  // 章节不在视口内时轨道停在端点，无需逐帧重写卡片变量
  const visible = scrollY + window.innerHeight > sectionTop && scrollY < sectionTop + sectionHeight;
  if (!visible && p === lastP) return;
  lastP = p;

  const translate = p * maxTranslate;
  lastTranslate = translate;
  track.style.transform = `translate3d(${-translate.toFixed(2)}px, 0, 0)`;

  // 卡片随离中心的距离做 3D 倾斜（几何由卡宽/步长推导，不读 rect）
  const viewportCenter = window.innerWidth / 2;
  track.querySelectorAll<HTMLElement>("[data-gallery-card]").forEach((card, index) => {
    const cardLeft = firstLeft + index * cardStep - translate;
    const distance = (cardLeft + cardWidth / 2 - viewportCenter) / window.innerWidth;
    // 角度压到 8° 以内：透视收窄不足 1px，卡片左缘才能与标题/进度轨严格对齐
    card.style.setProperty("--ry", `${(distance * 8).toFixed(2)}deg`);
  });

  railRef.value?.style.setProperty("--gp", p.toFixed(4));

  // 两端渐隐按进度淡入淡出：起始时左侧没有卡片被裁 ⇒ 不需要渐隐（否则会吃掉卡片内容）
  if (leftFadeRef.value) leftFadeRef.value.style.opacity = Math.min(1, p * 8).toFixed(3);
  if (rightFadeRef.value) rightFadeRef.value.style.opacity = Math.min(1, (1 - p) * 8).toFixed(3);
};

// 滚动调度：整站共享一条 scroll 监听 + 一条 rAF（见 useScrollRaf）
useScrollRaf(scrollY => {
  if (props.reduced) return;
  apply(scrollY);
});

onMounted(() => {
  if (props.reduced) return;
  measure();
  apply(window.scrollY);
});

if (import.meta.client) {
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
            <p v-if="subtitle" class="mt-2 max-w-xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              {{ subtitle }}
            </p>
          </div>
        </div>

        <!-- 轨道：裁在容器边界内，两端各留一段渐隐，卡片不会硬切在屏幕上 -->
        <div class="relative mt-8">
          <div :class="reduced ? 'overflow-x-auto pb-4' : 'overflow-hidden'">
            <div ref="trackRef" class="flex w-max gap-5 px-5 will-change-transform pb-1">
              <div
                v-for="content in contents"
                :key="content.cid"
                data-gallery-card
                class="w-[78vw] max-w-100 shrink-0"
                :style="
                  reduced
                    ? undefined
                    : {
                        transform: 'rotateY(var(--ry, 0deg))',
                        transition: 'transform 140ms linear',
                        transformStyle: 'preserve-3d',
                      }
                "
              >
                <HomeContentCard :content="content" :link="linkOf(content)" :show-category="true" :show-tags="true" />
              </div>
            </div>
          </div>

          <!-- 左右渐隐：用页面底色渐变，不用 mask（mask 会破坏 3D 合成上下文）。
               透明度由滚动进度驱动 —— 该端没有卡片被裁时就不渐隐，免得吃掉卡片内容 -->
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
        <div v-if="!reduced" class="mt-8 px-5">
          <div class="h-px w-full bg-slate-200 dark:bg-gray-700">
            <div ref="railRef" class="h-px w-full origin-left bg-blue-600 dark:bg-blue-400" style="transform: scaleX(var(--gp, 0))" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
