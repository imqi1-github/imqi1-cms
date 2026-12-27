<script setup lang="ts">
import { computed, ref } from "vue";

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
 * 滚动时背景 / 标题 / 前景三层按不同系数分离（位移由 CSS calc() 消费 --p/--px/--py）。
 */
const props = withDefaults(
  defineProps<{
    payload: HomePayload;
    /** 用户要求减少动效 → hero 不再撑出额外滚动行程 */
    reduced?: boolean;
  }>(),
  {
    reduced: false,
  },
);

const root = ref<HTMLElement | null>(null);
useHeroMotion(root);

const { siteSettings } = useSiteSettings();

const announce = computed(
  () => siteSettings.value?.homeCustomText || siteConfig.pages.homeCustomText,
);

const homeLinks = siteConfig.pages.homeLinks;

/** 每排重复几份（与 CSS 的 --copies 保持一致）：分类只有 4 个，单份撑不满一屏 */
const BAND_COPIES = 8;

/** 第一排：分类 */
const categoryBand = computed<MarqueeItem[]>(() =>
  props.payload.categories.map((category) => ({
    text: category.name,
    to: `/category/${category.slug}`,
  })),
);

/** 第二排：标签（从已发布文章的 tags 去重收集） */
const tagBand = computed<MarqueeItem[]>(() => {
  const map = new Map<string, MarqueeItem>();
  const collect = (contents: { tags?: { name: string; slug: string }[] }[]) => {
    contents.forEach((content) => {
      (content.tags ?? []).forEach((tag) => {
        if (tag.slug && !map.has(tag.slug)) {
          map.set(tag.slug, { text: tag.name, to: `/tag/${tag.slug}` });
        }
      });
    });
  };
  collect(props.payload.recentContents);
  props.payload.categoryRecentContents.forEach((block) =>
    collect(block.contents),
  );
  return [...map.values()];
});

/** 每排内容复制若干份再接起来，轨道整体位移 -100%/copies 即无缝循环 */
const bands = computed<MarqueeItem[][]>(() =>
  [categoryBand.value, tagBand.value].map((band) =>
    Array.from({ length: BAND_COPIES }, () => band).flat(),
  ),
);
</script>

<template>
  <div
    ref="root"
    data-hero-root
    class="relative"
    :class="reduced ? 'h-svh' : 'h-[calc(170svh-5rem)]'"
  >
    <div class="sticky top-0 h-svh overflow-hidden">
      <!-- ── 词带背景 ───────────────────────────────────────────── -->
      <div class="absolute inset-0 z-0">
        <div
          class="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_70%_at_50%_50%,rgb(59_130_246/0.14),transparent_70%)] dark:bg-[radial-gradient(90%_70%_at_50%_50%,rgb(37_99_235/0.2),transparent_70%)]"
        />

        <!-- 第一排：分类；第二排：标签。容器不能设 pointer-events-none / aria-hidden，
             否则链接既点不动也不被读屏软件识别 -->
        <div
          v-for="(band, bandIndex) in bands"
          :key="bandIndex"
          class="marquee-band absolute left-0 w-full overflow-hidden"
          :class="bandIndex === 0 ? 'top-[18%]' : 'bottom-[18%]'"
        >
          <div
            class="marquee-track"
            :class="bandIndex % 2 === 1 ? 'marquee-band-reverse' : ''"
          >
            <template v-for="(item, index) in band" :key="index">
              <NuxtLink
                v-if="item.to"
                :to="item.to"
                class="marquee-word marquee-word-link"
                >{{ item.text }}</NuxtLink
              >
              <span v-else class="marquee-word">{{ item.text }}</span>
            </template>
          </div>
        </div>
      </div>

      <!-- ── 标题 ───────────────────────────────────────────────── -->
      <div
        class="gallery-title pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-5 px-5 text-center"
      >
        <!-- 描述文字 -->
        <p
          class="max-w-xl text-sm leading-relaxed text-slate-500 dark:text-slate-400"
        >
          {{ siteConfig.seo.description }}
        </p>

        <!-- 站名取自站点信息 -->
        <h1
          class="text-[clamp(3rem,12vw,9rem)] leading-[0.9] font-black tracking-tighter text-slate-900 dark:text-white"
        >
          IM<span class="text-blue-600 dark:text-blue-500">QI1</span>
        </h1>

        <!-- 联系/入口图标行 -->
        <div
          class="mt-2 flex flex-wrap items-center justify-center gap-1 pointer-events-auto"
        >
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
      </div>

      <!-- ── 前景：头像 + 签名 ──────────────────────────────────── -->
      <div
        class="gallery-front absolute inset-x-0 bottom-0 z-20 px-5 pb-10 md:px-10 md:pb-12"
      >
        <div class="flex items-center gap-4 justify-center pointer-events-none">
          <img
            :src="publicAsset(siteConfig.site.avatarPath)"
            alt="头像"
            fetchpriority="high"
            class="size-14 shrink-0 rounded-full object-cover shadow-lg ring-2 ring-white/70 md:size-16 dark:ring-white/10"
          />
          <div
            class="max-w-sm text-[0.9rem] leading-relaxed text-slate-600 dark:text-slate-400 pointer-events-auto"
            v-html="announce"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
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

:global(.dark) .marquee-word {
  color: rgb(248 250 252 / 0.05);
  -webkit-text-stroke-color: rgb(148 163 184 / 0.16);
}

:global(.dark) .marquee-word-link:hover {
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
  transform: translate3d(
    calc(var(--px, 0) * 20px),
    calc(var(--p, 0) * -160px + var(--py, 0) * 26px),
    0
  );
}

/* 前景层：大幅上浮并淡出，最先离场 */
.gallery-front {
  transform: translate3d(
    calc(var(--px, 0) * 26px),
    calc(var(--p, 0) * -360px + var(--py, 0) * 32px),
    0
  );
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
