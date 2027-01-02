<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { fetchLatestContents } from '@/api/home'
import CoverBadges from '@/components/cover-badges/cover-badges.vue'
import Skeleton from '@/components/skeleton/skeleton.vue'
import { siteConfig } from '@/site.config'
import type { ArticleCard } from '@/types/content'
import { useRandomArticle } from '@/utils/discover'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'

const themeClass = useThemeClass()
const articles = ref<ArticleCard[]>([])
const loading = ref(true)

function getCoverFallback(title: string) {
  return title.trim().charAt(0) || '?'
}

const CARD_TAG_LIMIT = 1
function visibleCardTags(tags: string[]) {
  return tags.slice(0, CARD_TAG_LIMIT)
}

onShareAppMessage(() => defaultShareAppMessage('/pages/index/index'))
onShareTimeline(() => defaultShareTimeline())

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

const { pending, randomArticle } = useRandomArticle()
function goSearch() {
  uni.navigateTo({ url: '/pages/discover/index' })
}
</script>

<template>
  <view
    class="box-border w-full max-w-750px mx-auto min-h-screen bg-bg px-24rpx pt-48rpx pb-64rpx space-y-40rpx"
    :class="themeClass"
  >
    <view>
      <text class="block text-xs font-600 tracking-widest text-brand">
        {{ siteConfig.home.eyebrow }}
      </text>
      <view class="mt-20rpx text-display font-bold leading-hero tracking-tight text-ink">
        <block
          v-for="(line, i) in siteConfig.home.titleLines"
          :key="line"
        >
          {{ line }}<br v-if="i < siteConfig.home.titleLines.length - 1">
        </block>
      </view>
      <text class="block mt-20rpx text-base leading-relaxed text-ink-2">
        {{ siteConfig.home.description }}
      </text>

      <view class="flex gap-20rpx mt-40rpx">
        <view
          class="box-border flex-center h-72rpx px-36rpx bg-brand text-white border-1rpx border-solid border-transparent rounded-pill text-base font-600 trans-border"
          hover-class="press-border-brand-2"
          :hover-stay-time="80"
          @tap="goWebsite"
        >
          <text>{{ siteConfig.home.primaryButton.label }}</text>
        </view>
        <view
          class="box-border flex-center h-72rpx px-36rpx bg-brand-soft text-brand border-1rpx border-solid border-transparent rounded-pill text-base font-600 trans-border"
          hover-class="press-border-brand"
          :hover-stay-time="80"
          @tap="goAbout"
        >
          <text>{{ siteConfig.home.secondaryButton.label }}</text>
        </view>
      </view>
    </view>

    <view
      class="rounded-pill px-32rpx py-20rpx text-muted text-base border-1rpx border-solid border-border trans-border"
      hover-class="press-border-brand"
      :hover-stay-time="80"
      @tap="goSearch"
    >
      搜索文章
    </view>

    <view>
      <view class="flex items-center justify-between mb-24rpx">
        <view class="flex flex-col">
          <text class="text-xl font-bold tracking-snug text-ink">
            最近发布的文章
          </text>
          <view class="w-48rpx h-6rpx mt-10rpx rounded-3rpx bg-brand" />
        </view>
        <view class="flex items-center gap-8rpx">
          <view
            class="flex items-center py-8rpx pl-20rpx text-sm text-brand trans-opacity"
            hover-class="press-dim-60"
            :hover-stay-time="80"
            @tap="randomArticle"
          >
            <text>{{ pending ? '加载中…' : '随便看看' }}</text>
          </view>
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
        class="flex flex-col items-center my-120rpx text-base text-muted"
      >
        <wd-icon
          class-prefix="ri"
          name="file-text-line"
          custom-class="mb-20rpx text-80rpx text-border"
        />
        <text>还没有文章</text>
      </view>

      <template v-else>
        <view class="grid grid-cols-2 gap-20rpx">
          <view
            v-for="a in articles"
            :key="a.id"
            class="overflow-hidden border-1rpx border-solid border-border rounded-lg trans-border"
            hover-class="press-border-brand"
            :hover-stay-time="80"
            @tap="goArticle(a)"
          >
            <view class="relative h-200rpx overflow-hidden leading-zero bg-line">
              <wd-img
                v-if="a.cover"
                :src="a.cover"
                width="100%"
                height="200rpx"
                mode="aspectFill"
              />
              <view
                v-else
                class="flex-center h-full bg-brand-soft"
              >
                <text class="text-72rpx font-bold leading-none text-brand">
                  {{ getCoverFallback(a.title) }}
                </text>
              </view>
              <cover-badges
                :many-covers="a.manyCovers"
                :cover-count="a.coverCount"
                :travel-count="a.travelCount"
                pin-side="left"
              />
            </view>
            <view class="px-22rpx pt-20rpx pb-24rpx">
              <text class="line-clamp-2 overflow-hidden min-h-82rpx text-md font-600 leading-title text-ink">
                {{ a.title }}
              </text>
              <view class="flex items-center mt-14rpx text-xs text-muted">
                <view class="flex flex-1 items-center gap-10rpx min-w-0 overflow-hidden">
                  <text
                    v-for="cat in a.categories"
                    :key="cat.slug"
                    class="flex-shrink-0 px-14rpx text-20rpx leading-relaxed text-white bg-brand rounded-pill"
                  >
                    {{ cat.name }}
                  </text>
                  <text class="flex-shrink-0 whitespace-nowrap">
                    {{ a.publishedAt }}
                  </text>
                </view>
                <view
                  v-if="a.tags.length"
                  class="flex flex-shrink-0 items-center gap-10rpx min-w-0 max-w-p45 ml-12rpx overflow-hidden"
                >
                  <text
                    v-for="tag in visibleCardTags(a.tags)"
                    :key="tag"
                    class="min-w-0 truncate"
                  >
                    {{ tag }}
                  </text>
                  <text
                    v-if="a.tags.length > CARD_TAG_LIMIT"
                    class="flex-shrink-0 text-brand"
                  >
                    …
                  </text>
                </view>
              </view>
            </view>
          </view>
        </view>

        <view class="flex items-center justify-center gap-12rpx !mt-56rpx">
          <view class="w-32rpx h-2rpx bg-muted opacity-50" />
          <view class="w-32rpx h-2rpx bg-muted opacity-50" />
        </view>
      </template>
    </view>
  </view>
</template>
