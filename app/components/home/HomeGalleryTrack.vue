<script setup lang="ts">
import type { HomeContent } from "~/types/pages/homepage";

/**
 * 横向文章画廊：原生 overflow-x 滚动，触摸横滑 / 触控板横滑 / Shift+滚轮都直接可用。
 * 窄屏强制逐张吸附，宽屏用 proximity 避免把纵向滚轮锁在横向上。
 */
withDefaults(
  defineProps<{
    contents: HomeContent[];
    /** 章节标题 */
    heading?: string;
    /** 标题下的说明文字 */
    subtitle?: string;
    /** 锚点 id（供深链跳转） */
    anchor?: string;
  }>(),
  {
    heading: "最近写的",
    subtitle: "最近更新的几篇文章都在这里。",
    anchor: undefined,
  },
);

const linkOf = (content: HomeContent) => `/content/${content.categories?.[0]?.slug || "content"}/${content.slug || content.cid}`;
</script>

<template>
  <div :id="anchor" v-scroll-reveal.no-transform class="relative">
    <div class="mx-auto w-full max-w-6xl">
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
      </div>

      <!-- 原生横向滚动行：scroll-px 让吸附后的卡片与标题共享 20px 左缘 -->
      <div class="relative mt-8 [@media(max-height:600px)]:mt-5">
        <div
          class="gallery-scroller flex snap-x snap-mandatory scroll-px-5 gap-5 overflow-x-auto overscroll-x-contain px-5 pt-1 pb-4 md:snap-proximity"
        >
          <div
            v-for="content in contents"
            :key="content.cid"
            data-gallery-card
            class="w-[78vw] max-w-100 shrink-0 snap-start [@media(max-height:600px)]:max-w-80 [@media(max-height:480px)]:max-w-64"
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
    </div>
  </div>
</template>

<style scoped>
.gallery-scroller {
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-color: rgb(203 213 225 / 0.9) transparent;
}

.gallery-scroller::-webkit-scrollbar {
  height: 6px;
}

.gallery-scroller::-webkit-scrollbar-track {
  background: transparent;
}

.gallery-scroller::-webkit-scrollbar-thumb {
  border-radius: 9999px;
  background-color: rgb(203 213 225 / 0.9);
}

.gallery-scroller::-webkit-scrollbar-thumb:hover {
  background-color: rgb(148 163 184 / 0.95);
}

:global(.dark .gallery-scroller) {
  scrollbar-color: rgb(71 85 105 / 0.9) transparent;
}

:global(.dark .gallery-scroller::-webkit-scrollbar-thumb) {
  background-color: rgb(71 85 105 / 0.9);
}

:global(.dark .gallery-scroller::-webkit-scrollbar-thumb:hover) {
  background-color: rgb(100 116 139 / 0.95);
}
</style>
