<script setup lang="ts">
import { computed } from "vue";

import type { WaterfallItem } from "~/types/components/waterfall";
import type { HomePayload } from "~/types/pages/homepage";

const props = defineProps<{
  payload: HomePayload;
}>();

/** 图片文章的所有封面铺成一面墙 */
const images = computed<WaterfallItem[]>(() => {
  const list: WaterfallItem[] = [];
  props.payload.photoContents.forEach((content) => {
    (content.covers ?? []).forEach((cover) => {
      list.push({
        url: cover.url,
        desc: cover.desc,
        width: cover.width,
        height: cover.height,
        title: content.title,
        slug: content.slug,
        cid: content.cid,
        categorySlug: content.categories?.[0]?.slug,
      });
    });
  });
  return list;
});
</script>

<template>
  <div>
    <WaterfallGrid v-if="images.length" :items="images" />
    <p
      v-else
      class="py-16 text-center text-sm text-slate-400 dark:text-slate-600"
    >
      还没有上传图片
    </p>

    <div v-if="payload.site.photoCategorySlug" class="mt-10 text-center">
      <NuxtLink
        :to="`/category/${payload.site.photoCategorySlug}`"
        data-glow="pill"
        class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-5 py-2.5 text-sm text-slate-700 transition-colors duration-300 hover:text-blue-600 dark:border-gray-700 dark:text-slate-200 dark:hover:text-blue-400"
      >
        查看全部图片
        <Icon name="ri:arrow-right-line" class="size-4" />
      </NuxtLink>
    </div>
  </div>
</template>
