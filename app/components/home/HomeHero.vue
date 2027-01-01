<script setup lang="ts">
import { computed, ref } from "vue";

import { optimizedImageUrl } from "#shared/image-url";
import { useHeroMotion } from "~/composables/useHeroMotion";
import { useSiteSettings } from "~/composables/useSiteSettings";
import { siteConfig } from "~~/site.config";
import type { HomePayload, MarqueeItem } from "~/types/pages/homepage";

/**
 * 首页英雄区：两条反向无限滚动的词带 + 居中巨字。
 *
 * 第一排是分类、第二排是标签，**都是真实链接**（分类 → 分类页，标签 → 标签页）。
 * 词带背景是纯装饰（pointer-events-none），标题层也设为 pointer-events-none，
 * 否则盖在词带上方会挡住链接点击。
 *
 * 滚动时背景 / 标题 / 前景三层按不同系数分离（位移由 CSS calc() 消费 --p/--pointer-nx/--py）。
 */
const props = withDefaults(
  defineProps<{
    payload: HomePayload;
    /** 减少动效时取消额外滚动行程 */
    reduced?: boolean;
  }>(),
  {
    reduced: false,
  },
);

const root = ref<HTMLElement | null>(null);
useHeroMotion(root);

const { siteSettings } = useSiteSettings();

const announce = computed(() => siteSettings.value?.homeCustomText || siteConfig.pages.homeCustomText);

const homeLinks = siteConfig.pages.homeLinks;

/** 每排重复几份（与 CSS 的 --copies 保持一致）：分类只有 4 个，单份撑不满一屏 */
const BAND_COPIES = 8;

/** 第一排：分类 */
const categoryBand = computed<MarqueeItem[]>(() =>
  props.payload.categories.map(category => ({
    text: category.name,
    to: `/category/${category.slug}`,
  })),
);

/** 第二排：标签（从已发布文章的 tags 去重收集） */
const tagBand = computed<MarqueeItem[]>(() => {
  const map = new Map<string, MarqueeItem>();
  const collect = (contents: { tags?: { name: string; slug: string }[] }[]) => {
    contents.forEach(content => {
      (content.tags ?? []).forEach(tag => {
        if (tag.slug && !map.has(tag.slug)) {
          map.set(tag.slug, { text: tag.name, to: `/tag/${tag.slug}` });
        }
      });
    });
  };
  collect(props.payload.recentContents);
  props.payload.categoryRecentContents.forEach(block => collect(block.contents));
  return [...map.values()];
});

/** 每排内容复制若干份再接起来，轨道整体位移 -100%/copies 即无缝循环 */
const bands = computed<MarqueeItem[][]>(() =>
  [categoryBand.value, tagBand.value].map(band => Array.from({ length: BAND_COPIES }, () => band).flat()),
);
</script>

<template>
  <div ref="root" data-hero-root class="relative" :class="reduced ? 'h-svh' : 'h-[calc(170svh-5rem)]'">
    <div class="sticky top-0 flex h-svh flex-col overflow-hidden">
      <!-- ── 词带背景 ───────────────────────────────────────────── -->
      <div class="absolute inset-0 z-0">
        <div class="pixel-paper pointer-events-none absolute inset-0" />
        <div class="pointer-events-none absolute inset-0 hero-glow" />

        <!-- 第一排：分类；第二排：标签。容器不能设 pointer-events-none / aria-hidden，
             否则链接既点不动也不被读屏软件识别 -->
        <div
          v-for="(band, bandIndex) in bands"
          :key="bandIndex"
          class="marquee-band absolute left-0 w-full overflow-hidden"
          :class="bandIndex === 0 ? 'top-[18%]' : 'bottom-[18%]'"
        >
          <div class="marquee-track" :class="bandIndex % 2 === 1 ? 'marquee-band-reverse' : ''">
            <template v-for="(item, index) in band" :key="index">
              <NuxtLink v-if="item.to" :to="item.to" class="marquee-word marquee-word-link">{{ item.text }}</NuxtLink>
              <span v-else class="marquee-word">{{ item.text }}</span>
            </template>
          </div>
        </div>
      </div>

      <!-- ── 标题 ───────────────────────────────────────────────── -->
      <!-- 标题在「导航以下、头像签名以上」的剩余空间内居中；矮视口收紧行距与字号，避免与底部签名重叠 -->
      <div
        class="gallery-title pointer-events-none relative z-30 flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-5 pt-20 text-center [@media(max-height:520px)]:gap-3"
      >
        <!-- 描述文字 -->
        <p class="max-w-xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          {{ siteConfig.seo.description }}
        </p>

        <!-- 站名取自站点信息 -->
        <h1
          class="hero-wordmark pointer-events-auto text-[clamp(3rem,12vw,9rem)] leading-[0.9] font-black [@media(max-height:520px)]:text-[clamp(2.5rem,10vw,6rem)] tracking-tighter text-slate-900 dark:text-white"
        >
          <span class="hero-wordmark-part" data-glow-text data-text="IM">IM</span
          ><span class="hero-wordmark-part hero-wordmark-accent text-red-600 dark:text-red-500" data-glow-text data-text="QI1">QI1</span>
        </h1>

        <!-- 联系/入口图标行 -->
        <div class="mt-2 flex flex-wrap items-center justify-center gap-1 pointer-events-auto">
          <template v-for="link in homeLinks" :key="link.name">
            <SiteQrcodeButton v-if="link.qrcode" :link="link" />
            <a
              v-else
              v-tooltip="link.name"
              :href="link.link"
              :target="link.target ? '_blank' : undefined"
              :rel="link.target ? 'noopener noreferrer' : undefined"
              :aria-label="link.name"
              class="group relative flex size-9 items-center justify-center rounded-md text-slate-500 transition-all duration-200 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-gray-800 dark:hover:text-white"
            >
              <Icon :name="link.icon" aria-hidden="true" class="size-5" mode="svg" />
            </a>
          </template>
        </div>

        <!-- 向下滚动提示 -->
        <Icon
          name="ri:mouse-line"
          aria-hidden="true"
          mode="svg"
          class="pointer-events-none mt-1 size-4 text-slate-400 motion-safe:animate-bounce dark:text-slate-500 [@media(max-height:520px)]:hidden"
        />
      </div>

      <!-- ── 前景：头像 + 签名 ──────────────────────────────────── -->
      <div class="gallery-front relative z-20 shrink-0 px-5 pb-10 md:px-10 md:pb-12">
        <div class="flex items-center gap-4 justify-center pointer-events-none">
          <div data-glow="blue" data-glow-halo class="hero-avatar pointer-events-auto relative shrink-0 rounded-full">
            <img
              :src="optimizedImageUrl(publicAsset(siteConfig.site.avatarPath), 192, 85)"
              alt="头像"
              fetchpriority="high"
              decoding="async"
              class="relative z-10 block size-14 rounded-full object-cover shadow-lg ring-2 ring-white/70 md:size-16 dark:ring-white/10"
            />
          </div>
          <div class="max-w-sm text-[0.9rem] leading-relaxed text-slate-600 dark:text-slate-400 pointer-events-auto" v-html="announce" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 用普通规则而非 Tailwind 任意值：生产构建 Lightning CSS 会省掉默认的 at 50% 50%，被 autoprefixer 误判为旧语法 */
.hero-glow {
  background-image: radial-gradient(90% 70% at 50% 50%, rgb(59 130 246 / 0.14), transparent 70%);
}

:global(.dark .hero-glow) {
  background-image: radial-gradient(90% 70% at 50% 50%, rgb(37 99 235 / 0.2), transparent 70%);
}

/* 字标用 data-glow-text 的文字边缘光；大字号配更大光斑，QI1 换红光 */
.hero-avatar {
  --pointer-glow-spot-size: 90px;
  --pointer-glow-opacity: 0.3;
  --pointer-glow-border-opacity: 0.85;
  --pointer-glow-blur: 12px;
}

.hero-wordmark {
  --glow-text-spot-size: 120px;
  --glow-text-stroke: 3px;
  --glow-text-color: 148 163 184;
  --glow-text-stroke-opacity: 0.9;
  cursor: default;
}

/* 两段各是一个 glow 宿主，data-text 必须等于自身全部文字，副本才会与原字重合 */
.hero-wordmark-part {
  display: inline-block;
}

.hero-wordmark-accent {
  --glow-text-color: 248 113 113;
}

:global(.dark .hero-wordmark) {
  --glow-text-color: 203 213 225;
}

:global(.dark .hero-wordmark-accent) {
  --glow-text-color: 248 113 113;
}

/**
 * 词带：每排重复 --copies 份，轨道整体位移 -100%/copies 即无缝循环。
 * 站点分类只有 4 个，单份撑不满一屏 ⇒ 复制多份才不会出现右侧留白。
 * 时长按份数线性拉长 ⇒ 滚动速度恒定，不会因为复制变多而变快。
 */
.marquee-track {
  --copies: 8;
  display: flex;
  width: max-content;
  animation: marquee-scroll calc(23s * var(--copies)) linear infinite;
}

.marquee-band-reverse .marquee-track {
  animation-direction: reverse;
}

.marquee-word {
  padding-inline: 3.5rem;
  font-size: clamp(2.4rem, 6vw, 5rem);
  font-weight: 900;
  letter-spacing: -0.03em;
  color: rgb(15 23 42 / 0.07);
  white-space: nowrap;
  -webkit-text-stroke: 1px rgb(100 116 139 / 0.18);
  transition: color 0.3s ease;
}

/* 可点击的词带条目：悬停时浮出实色，提示「这是个链接」 */
.marquee-word-link {
  cursor: pointer;
}

.marquee-word-link:hover {
  color: rgb(15 23 42 / 0.38);
  -webkit-text-stroke-color: rgb(59 130 246 / 0.45);
}

:global(.dark .marquee-word) {
  color: rgb(248 250 252 / 0.05);
  -webkit-text-stroke-color: rgb(148 163 184 / 0.16);
}

:global(.dark .marquee-word-link:hover) {
  color: rgb(248 250 252 / 0.32);
  -webkit-text-stroke-color: rgb(96 165 250 / 0.5);
}

@keyframes marquee-scroll {
  from {
    transform: translateX(0);
  }

  to {
    transform: translateX(calc(-100% / var(--copies)));
  }
}

/* 标题层：小幅上浮（比页面更快 ⇒ 更近） */
.gallery-title {
  transform: translate3d(calc(var(--pointer-nx, 0) * 20px), calc(var(--p, 0) * -160px + var(--py, 0) * 26px), 0);
}

/* 前景层：大幅上浮并淡出，最先离场 */
.gallery-front {
  transform: translate3d(calc(var(--pointer-nx, 0) * 26px), calc(var(--p, 0) * -360px + var(--py, 0) * 32px), 0);
  opacity: calc(1 - var(--p, 0) * 1.5);
}

@media (prefers-reduced-motion: reduce) {
  .marquee-track {
    animation: none;
  }

  .gallery-title,
  .gallery-front {
    transform: none !important;
    opacity: 1 !important;
  }
}
</style>
