<script setup lang="ts">
import { computed } from "vue";

import { useHydratedDate } from "~/composables/useHydratedDate";
import type { HomePayload } from "~/types/pages/homepage";

const props = defineProps<{
  payload: HomePayload;
}>();

const { format } = useHydratedDate();

/** 文章总数：各分类文章数求和（分类接口已带 contentCount，不必再单独统计） */
const articleCount = computed(() =>
  props.payload.categories.reduce((sum, category) => sum + (category.contentCount || 0), 0),
);

/** 图片数：图片文章的封面总数 */
const photoCount = computed(() =>
  props.payload.photoContents.reduce((sum, photo) => sum + (photo.covers?.length ?? 0), 0),
);

/** 最近一次更新 */
const latestUpdate = computed(() => {
  const times = props.payload.recentContents
    .map(content => new Date(content.created).getTime())
    .filter(time => !Number.isNaN(time));
  if (!times.length) return "";
  return format(new Date(Math.max(...times)));
});

const stats = computed(() => [
  { label: "已发布文章", value: String(articleCount.value), unit: "篇" },
  { label: "内容分类", value: String(props.payload.categories.length), unit: "个" },
  { label: "站内图片", value: String(photoCount.value), unit: "张" },
  { label: "最近更新", value: latestUpdate.value, unit: "" },
]);
</script>

<template>
  <div class="grid gap-12 lg:grid-cols-[1.35fr_1fr] lg:gap-16">
    <!-- 宣言：夹在两段陈述之间 -->
    <div>
      <p
        v-scroll-reveal
        class="text-[0.95rem] leading-[1.9] tracking-[0.02em] text-slate-600 dark:text-slate-400">
        起初建站只是一时兴起，和大多数人一样，我只是想记录下自己学习编程的心路历程和笔记，供自己以后有个参考。刚开始我以为有一个自己的网站是一个小众爱好，直到后来我才发现网络上有很多对此感兴趣的伙伴，于是我开始和他们保持联系。随着时间的增长，我对软件开发有了更浓厚的兴趣，我开始和同学、朋友交流，也有了自己独立开发的想法。
      </p>

      <blockquote
        v-scroll-reveal="{ delay: 80 }"
        class="my-10 border-l-2 border-blue-500 pl-6 md:pl-8">
        <p class="text-2xl leading-relaxed font-black tracking-tight text-slate-900 md:text-[1.75rem] dark:text-white">
          一切有趣的事情<br>
          都会在此记录。
        </p>
      </blockquote>

      <p
        v-scroll-reveal="{ delay: 140 }"
        class="text-[0.95rem] leading-[1.9] tracking-[0.02em] text-slate-600 dark:text-slate-400">
        在这之前我曾换过多个框架、主题，最终还是觉得自己开发一个主题最有成就感，也最能证明自己真正地学到了东西 —— 所以你能在这里看到这些文字，也能看到我在此记录的其他内容。
      </p>
    </div>

    <!-- 统计：整体一次渐入 -->
    <dl
      v-scroll-reveal data-glow
      class="grid grid-cols-2 gap-px self-start overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 dark:border-gray-700 dark:bg-gray-700">
      <div
        v-for="stat in stats"
        :key="stat.label"
        class="bg-white px-5 py-6 dark:bg-gray-900">
        <dt class="text-[0.72rem] font-medium tracking-[0.18em] text-slate-400 dark:text-slate-500">
          {{ stat.label }}
        </dt>
        <dd class="mt-2 text-3xl font-black text-slate-900 dark:text-white">
          {{ stat.value }}
          <span v-if="stat.unit" class="ml-1 text-sm font-medium text-slate-400 dark:text-slate-500">{{ stat.unit }}</span>
        </dd>
      </div>
    </dl>
  </div>
</template>
