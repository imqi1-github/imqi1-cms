<script setup lang="ts">
import LivePhoto from "./LivePhoto.vue";

import type { Props, WaterfallItem } from "~/types/components/waterfall";

const props = withDefaults(defineProps<Props>(), {
  asLink: true,
  lazy: true,
  items: () => [] as WaterfallItem[],
});

const getLinkUrl = (item: WaterfallItem) => {
  if (!props.asLink) return undefined;
  const category = item.categorySlug || "uncategorized";
  const slug = item.slug || item.cid?.toString() || "";
  return `/content/${category}/${slug}`;
};

const getAltText = (item: WaterfallItem) => {
  return item.desc && item.desc.trim()
    ? `${item.desc} - ${item.title}`
    : item.title;
};

const getAspectRatio = (item: WaterfallItem) => {
  if (!item.width || !item.height) return undefined;
  return `${item.width} / ${item.height}`;
};
</script>

<template>
  <!-- 外层：columns 容器 -->
  <div
    class="w-full columns-1 min-[465px]:columns-2 md:columns-3 lg:columns-4 gap-1.5"
  >
    <template v-for="(item, index) in items" :key="index">
      <!-- 链接模式 -->
      <NuxtLink
        v-if="asLink"
        :to="getLinkUrl(item)"
        :aria-label="`查看图片：${getAltText(item)}`"
        class="waterfall-item group mb-1.5 block break-inside-avoid"
      >
        <div
          data-glow
          data-glow-image
          class="waterfall-card relative rounded-[15px] overflow-hidden border border-slate-200 bg-white transition-all duration-300 dark:border-gray-700 dark:bg-gray-900"
          :style="{ aspectRatio: getAspectRatio(item) }"
        >
          <LivePhoto
            :src="item.url"
            :alt="getAltText(item)"
            :aspect-ratio="getAspectRatio(item)"
            :show-placeholder="false"
            class="w-full h-full object-cover"
            :lazy="props.lazy"
          />

          <div
            class="absolute inset-0 bg-linear-to-t from-black/35 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none"
          >
            <div class="absolute bottom-0 left-0 right-0 px-2 py-1">
              <p
                class="text-white text-xs text-center font-medium line-clamp-2"
              >
                {{ getAltText(item) }}
              </p>
            </div>
          </div>
        </div>
      </NuxtLink>

      <!-- 非链接模式 -->
      <div v-else class="waterfall-item group mb-1.5 block break-inside-avoid">
        <div
          data-glow
          data-glow-image
          class="waterfall-card relative rounded-[15px] overflow-hidden border border-slate-200 bg-white transition-all duration-300 dark:border-gray-700 dark:bg-gray-900"
          :style="{ aspectRatio: getAspectRatio(item) }"
        >
          <LivePhoto
            :src="item.url"
            :alt="getAltText(item)"
            :aspect-ratio="getAspectRatio(item)"
            :show-placeholder="false"
            class="w-full h-full object-cover"
            :lazy="props.lazy"
          />

          <div
            class="absolute inset-0 bg-linear-to-t from-black/35 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none"
          >
            <div class="absolute bottom-0 left-0 right-0 px-2 py-1">
              <p
                class="text-white text-xs text-center font-medium line-clamp-2"
              >
                {{ getAltText(item) }}
              </p>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* 外层不能用 contain:paint：会裁掉内层卡片的 glow 光斑；绘制隔离放在 .waterfall-card 自身 */
.waterfall-item {
  contain: layout;
}

.waterfall-card {
  contain: paint;
}
</style>
