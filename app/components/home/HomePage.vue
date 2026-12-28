<script setup lang="ts">
import type { HomePayload } from "~/types/pages/homepage";

/**
 * 首页骨架：Hero + 五个章节 + 尾部快捷入口。
 *
 * 整体是一条「叙事式长页」：英雄区 → 关于 → 精选（横向画廊）→ 分类 → 图片 → 订阅与日志。
 * 章节不再编号，用眉标 + 大标题区分；顶部的整页进度条已移除。
 */
withDefaults(
  defineProps<{
    payload: HomePayload;
    /** 用户要求减少动效 */
    reduced?: boolean;
  }>(),
  {
    reduced: false,
  },
);

/** 更新日志只展示前 3 条 —— 一条日志常有十几条，全展开会把右栏拉得比左栏高得多 */
const MAX_CHANGELOG_ENTRIES = 3;

/** 尾部快捷入口 */
const quickLinks = [
  { to: "/subscribes", label: "我的订阅", icon: "ri:rss-line" },
  { to: "/archiving", label: "归档", icon: "ri:archive-line" },
  { to: "/map", label: "足迹地图", icon: "ri:map-pin-line" },
  { to: "/sitemap", label: "站点地图", icon: "ri:node-tree" },
  { to: "/changelogs", label: "更新日志", icon: "ri:git-commit-line" },
  { to: "/agreement", label: "协议", icon: "ri:file-text-line" },
];
</script>

<template>
  <!-- 突破 <main> 的 pt-20 / px-5，让 Hero 真正满幅（章节自带 px-5，不受影响） -->
  <div class="relative -mx-5 -mt-20">
    <HomeHero :payload="payload" :reduced="reduced" />

    <!-- ── 关于 ────────────────────────────────────────────────── -->
    <HomeSection anchor="ch-about" eyebrow="About" title="这里记录什么">
      <HomeIntro :payload="payload" />
    </HomeSection>

    <!-- ── 精选：钉住的横向画廊 ─────────────────────────────────── -->
    <HomeGalleryTrack
      anchor="ch-gallery"
      :contents="payload.recentContents"
      :reduced="reduced"
    />

    <!-- ── 分类漫游 ────────────────────────────────────────────── -->
    <!-- 分类章节：壳不整体渐入，章节头一个渐入，每个分类块在 HomeCategories 内逐个渐入 -->
    <HomeSection
      anchor="ch-categories"
      eyebrow="Categories"
      title="文章分类"
      desc="每个分类都是一条生活的支线。"
      :reveal="false"
    >
      <HomeCategories :blocks="payload.categoryRecentContents" />
    </HomeSection>

    <!-- ── 图片墙 ──────────────────────────────────────────────── -->
    <HomeSection
      anchor="ch-photos"
      eyebrow="Photos"
      title="最近发布的的照片"
      desc="小物件、风景、合照，值得记录的瞬间。"
    >
      <HomePhotoWall :payload="payload" />
    </HomeSection>

    <!-- ── 订阅与日志 ──────────────────────────────────────────── -->
    <HomeSection
      anchor="ch-feed"
      eyebrow="Elsewhere"
      title="我在读，以及改了什么"
      desc="左边是我订阅的博客，右边是这个站点自己的更新记录。"
    >
      <HomeFeed
        :subscribe-posts="payload.subscribePosts"
        :changelogs="payload.changelogs"
        :max-changelog-entries="MAX_CHANGELOG_ENTRIES"
      />
    </HomeSection>

    <!-- ── 尾部快捷入口 ────────────────────────────────────────── -->
    <footer class="mx-auto w-full max-w-6xl px-5 pb-20">
      <div v-scroll-reveal class="flex flex-wrap items-center justify-center gap-2.5">
        <NuxtLink
          v-for="link in quickLinks"
          :key="link.to"
          :to="link.to"
          data-glow="pill"
          class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-2 text-sm text-slate-600 transition-colors duration-300 hover:text-blue-600 dark:border-gray-700 dark:text-slate-300 dark:hover:text-blue-400"
        >
          <Icon :name="link.icon" class="size-4" />
          {{ link.label }}
        </NuxtLink>
        <a
          href="/feed"
          target="_blank"
          rel="noopener noreferrer"
          data-glow="pill"
          class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-2 text-sm text-slate-600 transition-colors duration-300 hover:text-blue-600 dark:border-gray-700 dark:text-slate-300 dark:hover:text-blue-400"
        >
          <Icon name="ri:rss-fill" class="size-4" />
          订阅本站
        </a>
      </div>
    </footer>
  </div>
</template>
