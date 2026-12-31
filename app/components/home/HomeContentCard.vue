<script setup lang="ts">
import { computed } from "vue";

import { useHydratedDate } from "~/composables/useHydratedDate";
import type { HomeContent } from "~/types/pages/homepage";

const props = withDefaults(
  defineProps<{
    content: HomeContent;
    /** 文章链接 */
    link: string;
    /** 分类名（分类文章块里显示） */
    categoryName?: string;
    /** 紧凑模式：缩小封面高度，用于侧栏/画廊等窄容器 */
    compact?: boolean;
    /** 显示分类按钮（可点击 → 分类页） */
    showCategory?: boolean;
    /** 显示标签（可点击 → 标签页） */
    showTags?: boolean;
    /** 封面 sizes 描述（按所在网格选宽度） */
    sizes?: string;
  }>(),
  {
    categoryName: "",
    compact: false,
    showCategory: false,
    showTags: true,
    sizes: "(max-width: 768px) 92vw, (max-width: 1023px) 46vw, (max-width: 1279px) 36vw, 300px",
  },
);

const { format } = useHydratedDate();

const cover = computed(() => props.content.covers?.[0]);
const extraCovers = computed(() => Math.max((props.content.covers?.length ?? 1) - 1, 0));
const category = computed(() => props.categoryName || props.content.categories?.[0]?.name || "");
const categorySlug = computed(() => props.content.categories?.[0]?.slug || "");
const tags = computed(() => (props.content.tags ?? []).filter(tag => tag.slug).slice(0, 3));
</script>

<template>
  <div
    data-glow
    class="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition-colors duration-300 dark:border-gray-700 dark:bg-gray-900"
  >
    <!-- 封面 -->
    <div class="relative overflow-hidden bg-slate-100 dark:bg-gray-800" :class="compact ? 'aspect-video h-full' : 'aspect-16/10'">
      <NuxtLink :to="link" class="absolute inset-0" :aria-label="`阅读文章：${content.title}`">
        <img
          v-if="cover"
          :src="optimizedImageUrl(cover.url, 960)"
          :srcset="responsiveImageSrcSet(cover.url) || undefined"
          :sizes="sizes"
          :alt="content.title"
          class="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.06]"
          loading="lazy"
          decoding="async"
        />
        <div v-else class="flex h-full items-center justify-center text-5xl font-black text-slate-300 dark:text-gray-700">
          {{ content.title?.[0] }}
        </div>
      </NuxtLink>

      <!-- 多封面角标 -->
      <div
        v-if="extraCovers > 0"
        class="absolute top-3 right-3 z-5 flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[0.68rem] font-medium text-white backdrop-blur-sm"
      >
        <Icon name="ri:gallery-line" class="size-3.5" />
        <span>+{{ extraCovers }}</span>
      </div>

      <!-- 关联地点角标 -->
      <div
        v-if="content.travelCount"
        class="absolute top-3 left-3 z-5 flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[0.68rem] font-medium text-white backdrop-blur-sm"
      >
        <Icon name="ri:map-pin-line" class="size-3.5" />
        <span>{{ content.travelCount }}</span>
      </div>
    </div>

    <!-- 文本 -->
    <div class="flex flex-1 flex-col gap-2 p-4">
      <div class="relative z-10 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.7rem] text-slate-500 dark:text-slate-400">
        <!-- 分类按钮 -->
        <NuxtLink
          v-if="showCategory && category && categorySlug"
          v-tooltip="'分类'"
          data-glow="pill"
          :to="`/category/${categorySlug}`"
          class="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:bg-gray-800 dark:text-slate-300 dark:hover:bg-blue-500/20 dark:hover:text-blue-300"
        >
          {{ category }}
        </NuxtLink>

        <!-- 标签 -->
        <template v-if="showTags">
          <NuxtLink
            v-for="tag in tags"
            :key="tag.slug"
            v-tooltip="`标签`"
            :to="`/tag/${tag.slug}`"
            class="flex items-center gap-px transition-colors hover:text-blue-600 dark:hover:text-blue-400"
          >
            <Icon name="ri-hashtag" class="size-3.5" />
            {{ tag.name }}
          </NuxtLink>
        </template>

        <time v-tooltip="`发布时间`" class="flex items-center gap-px">
          <Icon name="ri:time-line" class="size-3.5" />
          {{ format(content.created) }}
        </time>
        <span v-if="content.commentsNum" v-tooltip="`${content.commentsNum} 条评论`" class="flex items-center gap-px">
          <Icon name="ri:chat-2-line" class="size-3.5" />
          {{ content.commentsNum }}
        </span>
      </div>

      <h3
        class="line-clamp-2 text-base leading-snug font-bold text-slate-900 transition-colors group-hover:text-blue-600 dark:text-white dark:group-hover:text-blue-400"
      >
        <NuxtLink :to="link" class="rounded-sm">{{ content.title }}</NuxtLink>
      </h3>

      <p v-if="content.desc" class="line-clamp-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
        {{ content.desc }}
      </p>
    </div>
  </div>
</template>
