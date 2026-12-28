<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useDebounceFn, useEventListener } from "@vueuse/core";

import { useScrollRaf } from "~/composables/useScrollRaf";
import type { HomeCategoryBlock, HomeContent } from "~/types/pages/homepage";

/**
 * 分类漫游：左侧目录 + 右侧各分类的文章流。
 *
 * 目录项是按钮而不是带锚点的链接：点击用平滑滚动跳到对应分类，
 * URL 不带 # 锚点（不污染历史、不打断阅读位置），并预留顶部导航的高度。
 *
 * 目录会跟着滚动高亮当前所在分类（离视口中心最近的那个）。
 */
const props = defineProps<{
  blocks: HomeCategoryBlock[];
}>();

/** 顶部导航高度 + 一点呼吸：跳转后标题不会被导航遮住 */
const NAV_OFFSET = 96;

const activeIndex = ref(0);

const scrollToBlock = (slug: string) => {
  const el = document.getElementById(`cat-${slug}`);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - NAV_OFFSET;
  window.scrollTo({ top, behavior: "smooth" });
};

// 各分类块在文档中的位置：缓存后每帧纯算术，逐帧不读 getBoundingClientRect
let offsets: number[] | null = null;
const invalidate = () => {
  offsets = null;
};

const computeActive = (scrollY: number, viewportHeight: number) => {
  if (!offsets) {
    offsets = props.blocks.map((block) => {
      const el = document.getElementById(`cat-${block.category.slug}`);
      if (!el) return Number.POSITIVE_INFINITY;
      return el.getBoundingClientRect().top + scrollY;
    });
  }
  const center = scrollY + viewportHeight / 2;
  const list = offsets;
  let index = 0;
  list.forEach((offset, i) => {
    if (offset <= center) index = i;
  });
  if (index !== activeIndex.value) activeIndex.value = index;
};

useScrollRaf((scrollY, viewportHeight) => computeActive(scrollY, viewportHeight));

onMounted(() => {
  invalidate();
  computeActive(window.scrollY, window.innerHeight);
});

if (import.meta.client) {
  useEventListener(window, "resize", useDebounceFn(invalidate, 150), { passive: true });
}

const linkOf = (block: HomeCategoryBlock, content: HomeContent) =>
  `/content/${block.category.slug}/${content.slug || content.cid}`;
</script>

<template>
  <div class="grid gap-10 lg:grid-cols-[13rem_1fr] lg:gap-14">
    <!-- 左侧目录：sticky 定位不受 transform 影响，故只用不位移的淡入 -->
    <aside v-scroll-reveal.no-transform class="hidden lg:block">
      <div class="sticky top-28">
        <div class="text-[0.68rem] font-medium uppercase tracking-[0.28em] text-slate-400 dark:text-slate-600">
          分类漫游
        </div>
        <ul class="mt-5 space-y-1">
          <li v-for="(block, index) in blocks" :key="block.category.slug">
            <button
              type="button"
              class="group flex w-full items-baseline gap-3 rounded-lg border px-3 py-2 text-left transition-colors duration-300"
              :class="activeIndex === index
                ? 'border-blue-500 bg-slate-50 dark:border-blue-500 dark:bg-gray-800'
                : 'border-transparent'"
              @click="scrollToBlock(block.category.slug)">
              <span
                class="font-mono text-[0.7rem] transition-colors"
                :class="activeIndex === index
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-400 group-hover:text-blue-600 dark:text-slate-600 dark:group-hover:text-blue-400'">
                {{ String(index + 1).padStart(2, "0") }}
              </span>
              <span
                class="text-sm font-medium transition-colors"
                :class="activeIndex === index
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-600 group-hover:text-blue-600 dark:text-slate-400 dark:group-hover:text-blue-400'">
                {{ block.category.name }}
              </span>
            </button>
          </li>
        </ul>
      </div>
    </aside>

    <!-- 右侧分类块 -->
    <div class="space-y-16">
      <section
        v-for="block in blocks"
        :id="`cat-${block.category.slug}`"
        :key="block.category.slug"
        v-scroll-reveal>
        <div class="mb-6 flex flex-wrap items-baseline justify-between gap-3">
          <div class="flex items-baseline gap-3">
            <h3 class="text-xl font-black text-slate-900 dark:text-white">{{ block.category.name }}</h3>
            <span class="text-sm text-slate-500 dark:text-slate-400">{{ block.category.desc }}</span>
          </div>
          <NuxtLink
            :to="`/category/${block.category.slug}`"
            class="inline-flex items-center gap-1 text-sm text-blue-600 transition-colors hover:underline dark:text-blue-400">
            阅读更多
            <Icon name="ri:arrow-right-line" class="size-4" />
          </NuxtLink>
        </div>

        <!-- 断点策略：窄屏 3 篇一行一个；中等宽度 4 篇一行两个；宽屏回到 3 篇一行三个 -->
        <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <div
            v-for="(content, contentIndex) in block.contents"
            :key="content.cid"
            :class="contentIndex >= 3 ? 'hidden md:block xl:hidden' : ''">
            <HomeContentCard
              :content="content"
              :link="linkOf(block, content)"
              :show-category="false"
              :show-tags="true"
              compact />
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
