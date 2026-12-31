<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { fetchLatestContents } from '@/api/home'
import Skeleton from '@/components/skeleton/skeleton.vue'
import { siteConfig } from '@/site.config'
import type { ArticleCard } from '@/types/content'

const articles = ref<ArticleCard[]>([])
const loading = ref(true)

function getCoverFallback(title: string) {
  return title.trim().charAt(0) || '?'
}

onLoad(async () => {
  try {
    articles.value = await fetchLatestContents()
  }
  catch (error) {
    console.error(error)
    uni.showToast({ title: '文章加载失败', icon: 'none' })
  }
  finally {
    loading.value = false
  }
})

const goArticle = (a: ArticleCard) => {
  uni.navigateTo({ url: `/pages/content/detail?id=${a.id}` })
}
// 浏览文章：跳转网页版。小程序无法直接打开外部网址，复制链接到剪贴板由用户在浏览器打开。
const goWebsite = () => {
  uni.setClipboardData({
    data: siteConfig.siteUrl,
    success: () => uni.showToast({ title: '网页版链接已复制，请在浏览器打开', icon: 'none' }),
  })
}
// 关于：跳转应用内关于页
const goAbout = () => {
  uni.switchTab({ url: '/pages/about/index' })
}
// 查看全部：跳转归档页
const goArchive = () => {
  uni.switchTab({ url: '/pages/archive/index' })
}
</script>

<template>
  <view class="page">
    <view class="hero">
      <text class="hero__eyebrow">
        {{ siteConfig.home.eyebrow }}
      </text>
      <view class="hero__title">
        <block
          v-for="(line, i) in siteConfig.home.titleLines"
          :key="line"
        >
          {{ line }}<br v-if="i < siteConfig.home.titleLines.length - 1">
        </block>
      </view>
      <text class="hero__sub">
        {{ siteConfig.home.description }}
      </text>

      <view class="hero__actions">
        <wd-button
          type="primary"
          size="medium"
          custom-style="height:72rpx;padding:0 36rpx;background-color:var(--brand);color:#fff;border:none;border-radius:var(--r-pill);font-size:26rpx;font-weight:600"
          @click="goWebsite"
        >
          {{ siteConfig.home.primaryButton.label }}
        </wd-button>
        <wd-button
          type="primary"
          size="medium"
          custom-style="height:72rpx;padding:0 36rpx;background-color:var(--brand-soft);color:var(--brand);border:none;border-radius:var(--r-pill);font-size:26rpx;font-weight:600"
          @click="goAbout"
        >
          {{ siteConfig.home.secondaryButton.label }}
        </wd-button>
      </view>
    </view>

    <view class="section">
      <view class="section__head">
        <view class="section__main">
          <text class="section__name">
            最近发布的文章
          </text>
          <view class="section__accent" />
        </view>
        <view
          class="section__more"
          hover-class="section__more--press"
          @tap="goArchive"
        >
          <text>查看全部</text>
        </view>
      </view>

      <!-- 骨架屏：与真实卡片同构，避免数据返回后布局跳动 -->
      <skeleton
        v-if="loading"
        type="grid"
        :rows="6"
      />

      <view
        v-else-if="!articles.length"
        class="state"
      >
        <wd-icon
          class-prefix="ri"
          name="file-text-line"
          custom-class="state__icon"
        />
        <text>还没有文章</text>
      </view>

      <template v-else>
        <view class="grid">
          <view
            v-for="a in articles"
            :key="a.id"
            class="card"
            hover-class="card--press"
            :hover-stay-time="80"
            @tap="goArticle(a)"
          >
            <view class="card__cover">
              <wd-img
                v-if="a.cover"
                :src="a.cover"
                width="100%"
                height="200rpx"
                mode="aspectFill"
              />
              <view
                v-else
                class="card__cover-fallback"
              >
                <text class="card__cover-char">
                  {{ getCoverFallback(a.title) }}
                </text>
              </view>
            </view>
            <view class="card__body">
              <text class="card__title">
                {{ a.title }}
              </text>
              <view class="card__meta">
                <view class="card__meta-left">
                  <text
                    v-for="cat in a.categories"
                    :key="cat.slug"
                    class="card__cat"
                  >
                    {{ cat.name }}
                  </text>
                  <text class="card__time">
                    {{ a.publishedAt }}
                  </text>
                </view>
                <view
                  v-if="a.tags.length"
                  class="card__tags"
                >
                  <text
                    v-for="tag in a.tags"
                    :key="tag"
                    class="card__tag"
                  >
                    {{ tag }}
                  </text>
                </view>
              </view>
            </view>
          </view>
        </view>

        <view class="end">
          <view class="end__line" />
          <text class="end__text">
            已经到底啦
          </text>
          <view class="end__line" />
        </view>
      </template>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.page {
  min-height: 100vh;
  background: var(--bg);
}

/* ===== 英雄区 ===== */
.hero {
  padding: 48rpx 24rpx 8rpx;
}

.hero__eyebrow {
  display: block;
  font-size: var(--fs-xs);
  font-weight: 600;
  letter-spacing: 0.24em;
  color: var(--brand);
}

.hero__title {
  margin-top: 20rpx;
  font-size: var(--fs-display);
  font-weight: 700;
  line-height: 1.22;
  letter-spacing: -0.02em;
  color: var(--ink);
}

.hero__sub {
  display: block;
  margin-top: 20rpx;
  font-size: var(--fs-base);
  line-height: 1.7;
  color: var(--ink-2);
}

.hero__actions {
  display: flex;
  gap: 20rpx;
  margin-top: 40rpx;
}

/* ===== 最近发布 ===== */
.section {
  padding: 56rpx 24rpx 64rpx;
}

.section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24rpx;
}

.section__main {
  display: flex;
  flex-direction: column;
}

.section__accent {
  width: 48rpx;
  height: 6rpx;
  margin-top: 10rpx;
  border-radius: 3rpx;
  background: var(--brand);
}

.section__name {
  font-size: var(--fs-xl);
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink);
}

.section__more {
  display: flex;
  align-items: center;
  padding: 8rpx 0 8rpx 20rpx;
  font-size: var(--fs-sm);
  color: var(--brand);
  transition: opacity 0.15s ease;
}

.section__more--press {
  opacity: 0.6;
}

/* ===== 空态 ===== */
.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 120rpx 24rpx;
  font-size: var(--fs-base);
  color: var(--muted);
}

:deep(.state__icon) {
  margin-bottom: 20rpx;
  font-size: 80rpx;
  color: var(--border);
}

/* ===== 卡片网格 ===== */
.grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 20rpx;
}

.card {
  @include card-surface;

  overflow: hidden;
  transition: transform 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
}

.card--press {
  @include press-scale;

  border-color: var(--brand);
}

.card__cover {
  height: 200rpx;
  overflow: hidden;
  line-height: 0;
  background: var(--line);
}

.card__cover-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  background: var(--brand-soft);
}

.card__cover-char {
  font-size: 72rpx;
  font-weight: 700;
  line-height: 1;
  color: var(--brand);
}

.card__body {
  padding: 20rpx 22rpx 24rpx;
}

.card__title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  /* 单行标题也占满两行高度，保证卡片底对齐 */
  min-height: 82rpx;
  font-size: var(--fs-md);
  font-weight: 600;
  line-height: 1.45;
  color: var(--ink);
}

.card__meta {
  display: flex;
  align-items: center;
  margin-top: 14rpx;
  font-size: var(--fs-xs);
  color: var(--muted);
}

/* 左：分类胶囊 + 时间；右：标签 */
.card__meta-left {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10rpx;
  min-width: 0;
  overflow: hidden;
}

.card__cat {
  flex-shrink: 0;
  padding: 0 14rpx;
  font-size: 20rpx;
  line-height: 1.7;
  color: #fff;
  background: var(--brand);
  border-radius: var(--r-pill);
}

.card__time {
  flex-shrink: 0;
}

.card__tags {
  display: flex;
  flex-shrink: 0;
  gap: 15rpx;
  max-width: 45%;
  margin-left: 12rpx;
  overflow: hidden;
}

.card__tag {
  white-space: nowrap;
}

/* ===== 底部 ===== */
.end {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 56rpx;
}

.end__line {
  width: 64rpx;
  height: 2rpx;
  background: var(--line);
}

.end__text {
  margin: 0 20rpx;
  font-size: var(--fs-xs);
  letter-spacing: 0.15em;
  color: var(--muted);
}
</style>
