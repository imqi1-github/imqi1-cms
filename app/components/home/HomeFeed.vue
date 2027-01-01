<script setup lang="ts">
import { computed } from "vue";

import { getChangelogMeta } from "#shared/changelog";
import { useHydratedDate } from "~/composables/useHydratedDate";
import type { HomeChangelog, HomeSubscribe } from "~/types/pages/homepage";

/**
 * 尾部两栏：订阅源（我在读别人的博客）+ 更新日志（站点自己的变更）。
 * 一左一右并置，把「向外看」和「向内改」放在同一屏，形成叙事收束。
 */
const props = withDefaults(
  defineProps<{
    subscribePosts: HomeSubscribe[];
    changelogs: HomeChangelog[];
    /** 最多显示几条更新条目（0 = 全部）。日志常含十几条，全展开会把右栏拉得比左栏高得多 */
    maxChangelogEntries?: number;
  }>(),
  {
    maxChangelogEntries: 0,
  },
);

const { format } = useHydratedDate();

/** 截断后的更新条目 */
const visibleEntries = computed(() => {
  const log = props.changelogs[0];
  if (!log) return [];
  if (props.maxChangelogEntries > 0) return log.content.slice(0, props.maxChangelogEntries);
  return log.content;
});

/** 被折叠掉的条目数 */
const hiddenEntryCount = computed(() => {
  const log = props.changelogs[0];
  if (!log) return 0;
  return Math.max(log.content.length - visibleEntries.value.length, 0);
});
</script>

<template>
  <div class="grid gap-12 lg:grid-cols-2 lg:gap-16">
    <!-- 订阅源 -->
    <div>
      <div class="flex items-center justify-between gap-3">
        <h3 class="text-lg font-black text-slate-900 dark:text-white">我在读</h3>
        <NuxtLink
          to="/subscribes"
          :prefetch-on="{ visibility: false, interaction: true }"
          class="inline-flex items-center gap-1 text-sm text-blue-600 transition-colors hover:underline dark:text-blue-400"
        >
          全部订阅源
          <Icon name="ri:arrow-right-line" class="size-4" />
        </NuxtLink>
      </div>

      <ul v-if="subscribePosts.length" class="mt-5 space-y-3">
        <li v-for="post in subscribePosts" :key="post.id">
          <a
            :href="post.link || undefined"
            target="_blank"
            rel="noopener noreferrer"
            data-glow
            class="group relative flex items-start gap-3 overflow-hidden rounded-xl border border-slate-200 p-4 transition-colors duration-300 dark:border-gray-700"
          >
            <Avatar class="size-9 shrink-0">
              <AvatarImage
                v-if="post.subscribeAvatar"
                :src="post.subscribeAvatar"
                :alt="post.subscribeName"
                loading="lazy"
                decoding="async"
              />
              <AvatarFallback>{{ post.subscribeName?.charAt(0) || "?" }}</AvatarFallback>
            </Avatar>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 text-[0.7rem] text-slate-500 dark:text-slate-400">
                <span class="font-medium">{{ post.subscribeName }}</span>
                <span v-if="post.pubDate">· {{ format(post.pubDate) }}</span>
              </div>
              <h4
                class="mt-1 line-clamp-2 text-sm font-semibold text-slate-900 transition-colors group-hover:text-blue-600 dark:text-white dark:group-hover:text-blue-400"
              >
                {{ post.title }}
              </h4>
              <p v-if="post.description" class="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {{ post.description }}
              </p>
            </div>
            <SubscribeCover :cover="post.cover" :title="post.title" />
            <Icon
              name="lucide:external-link"
              class="mt-1 size-5 shrink-0 text-slate-500 transition-colors group-hover:text-blue-600 dark:text-slate-500 dark:group-hover:text-blue-400"
            />
          </a>
        </li>
      </ul>
      <p v-else class="mt-5 text-sm text-slate-400 dark:text-slate-600">暂无订阅内容</p>
    </div>

    <!-- 更新日志 -->
    <div>
      <div class="flex items-center justify-between gap-3">
        <h3 class="text-lg font-black text-slate-900 dark:text-white">改了什么</h3>
        <NuxtLink
          to="/changelogs"
          :prefetch-on="{ visibility: false, interaction: true }"
          class="inline-flex items-center gap-1 text-sm text-blue-600 transition-colors hover:underline dark:text-blue-400"
        >
          全部日志
          <Icon name="ri:arrow-right-line" class="size-4" />
        </NuxtLink>
      </div>

      <div v-if="changelogs.length" class="mt-5 space-y-3">
        <div
          v-for="log in changelogs"
          :key="log.id"
          data-glow
          class="relative overflow-hidden rounded-xl border border-slate-200 p-4 transition-colors duration-300 dark:border-gray-700"
        >
          <div class="mb-3 text-[0.7rem] text-slate-500 dark:text-slate-400">
            {{ formatAbsoluteDate(log.create_time) }}
          </div>
          <div class="space-y-2.5">
            <div v-for="(entry, index) in visibleEntries" :key="index" class="flex items-start gap-3">
              <span
                class="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[0.68rem] font-medium"
                :class="getChangelogMeta(entry.type).color"
              >
                <Icon :name="getChangelogMeta(entry.type).icon" class="size-3" />
                {{ getChangelogMeta(entry.type).label }}
              </span>
              <div
                class="prose prose-slate min-w-0 flex-1 max-w-none prose-p:text-sm prose-p:leading-relaxed markdown-content dark:prose-invert"
                v-html="entry.html"
              />
            </div>
          </div>

          <!-- 被折叠的条目数：给出提示，避免看起来像「日志只有这些」 -->
          <p
            v-if="hiddenEntryCount > 0"
            class="mt-3 border-t border-slate-100 pt-3 text-[0.7rem] text-slate-400 dark:border-gray-800 dark:text-slate-500"
          >
            还有 {{ hiddenEntryCount }} 条改动
          </p>
        </div>
      </div>
      <p v-else class="mt-5 text-sm text-slate-400 dark:text-slate-600">暂无更新记录</p>
    </div>
  </div>
</template>
