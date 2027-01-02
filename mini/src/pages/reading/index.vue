<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShareAppMessage, onShareTimeline, onShow } from '@dcloudio/uni-app'
import CoverBadges from '@/components/cover-badges/cover-badges.vue'
import type { FavoriteItem, HistoryItem, ReadingDisplayItem, ReadingTab } from '@/types/reading'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'
import {
  clearFavorites,
  clearHistory,
  loadFavorites,
  loadHistory,
  removeFavorite,
  removeHistory,
} from '@/utils/reading'

const themeClass = useThemeClass()
const activeTab = ref<ReadingTab>('favorites')
const favorites = ref<FavoriteItem[]>([])
const history = ref<HistoryItem[]>([])

const activeCount = computed(() => activeTab.value === 'favorites' ? favorites.value.length : history.value.length)
const displayList = computed<ReadingDisplayItem[]>(() => {
  if (activeTab.value === 'favorites') {
    return favorites.value.map(item => ({
      id: item.id,
      title: item.title,
      cover: item.cover,
      publishedAt: item.publishedAt,
      photo: item.photo,
      coverCount: item.coverCount,
      manyCovers: item.manyCovers,
      travelCount: item.travelCount,
      meta: `收藏于 ${formatDate(item.savedAt)}`,
      progress: 0,
      isHistory: false,
    }))
  }
  return history.value.map(item => ({
    id: item.id,
    title: item.title,
    cover: item.cover,
    publishedAt: item.publishedAt,
    photo: item.photo,
    coverCount: item.coverCount,
    manyCovers: item.manyCovers,
    travelCount: item.travelCount,
    meta: progressLabel(item.progress),
    progress: item.progress,
    isHistory: true,
  }))
})

function reload() {
  favorites.value = loadFavorites()
  history.value = loadHistory()
}

onShow(reload)
onShareAppMessage(() => defaultShareAppMessage('/pages/reading/index'))
onShareTimeline(() => defaultShareTimeline())

function switchTab(tab: ReadingTab) {
  activeTab.value = tab
}

function formatDate(timestamp: number) {
  const d = new Date(timestamp)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function openItem(item: ReadingDisplayItem) {
  const params = [`id=${item.id}`]
  if (item.photo) params.push('photo=1')
  // 从历史进入时恢复上次阅读位置；收藏进入从顶部开始
  if (activeTab.value === 'history') params.push('resume=1')
  uni.navigateTo({ url: `/pages/content/detail?${params.join('&')}` })
}

function removeItem(id: number) {
  if (activeTab.value === 'favorites') removeFavorite(id)
  else removeHistory(id)
  reload()
}

function clearActive() {
  if (!activeCount.value) return
  uni.showModal({
    title: activeTab.value === 'favorites' ? '清空收藏' : '清空历史',
    content: activeTab.value === 'favorites' ? '确定清空全部收藏吗？' : '确定清空全部阅读历史吗？',
    success: (res) => {
      if (!res.confirm) return
      if (activeTab.value === 'favorites') clearFavorites()
      else clearHistory()
      reload()
    },
  })
}

function coverFallback(title: string) {
  return title.trim().charAt(0) || '?'
}

function progressLabel(progress: number) {
  if (progress >= 100) return '已读完'
  if (progress > 0) return `已读 ${progress}%`
  return '刚刚开始'
}
</script>

<template>
  <view
    class="box-border w-full max-w-750px mx-auto min-h-screen bg-bg px-24rpx pt-40rpx pb-64rpx"
    :class="themeClass"
  >
    <!-- 标题 -->
    <view class="flex items-end justify-between mb-35rpx">
      <view class="flex flex-col">
        <text class="text-display font-bold tracking-snug text-ink">
          收藏与历史
        </text>
        <view class="w-56rpx h-6rpx mt-12rpx rounded-3rpx bg-brand" />
      </view>
      <text
        v-if="activeCount"
        class="mb-10rpx text-sm text-muted"
      >
        共 {{ activeCount }} 篇
      </text>
    </view>

    <view class="space-y-32rpx">
      <!-- 收藏 / 历史切换 -->
      <view class="flex items-center gap-16rpx">
        <view
          class="box-border flex items-center gap-10rpx px-28rpx py-14rpx rounded-pill border-1rpx border-solid border-transparent trans-border"
          :class="activeTab === 'favorites' ? 'bg-brand text-white' : 'text-muted border-border'"
          :hover-class="activeTab === 'favorites' ? 'press-border-brand-2' : 'press-border-brand'"
          :hover-stay-time="80"
          @tap="switchTab('favorites')"
        >
          <wd-icon
            class-prefix="ri"
            :name="activeTab === 'favorites' ? 'bookmark-3-fill' : 'bookmark-3-line'"
            :custom-class="activeTab === 'favorites' ? 'text-base text-white' : 'text-base text-muted'"
          />
          <text class="text-sm font-600">
            收藏 {{ favorites.length }}
          </text>
        </view>
        <view
          class="box-border flex items-center gap-10rpx px-28rpx py-14rpx rounded-pill border-1rpx border-solid border-transparent trans-border"
          :class="activeTab === 'history' ? 'bg-brand text-white' : 'text-muted border-border'"
          :hover-class="activeTab === 'history' ? 'press-border-brand-2' : 'press-border-brand'"
          :hover-stay-time="80"
          @tap="switchTab('history')"
        >
          <wd-icon
            class-prefix="ri"
            name="time-line"
            :custom-class="activeTab === 'history' ? 'text-base text-white' : 'text-base text-muted'"
          />
          <text class="text-sm font-600">
            历史 {{ history.length }}
          </text>
        </view>
        <view
          v-if="activeCount"
          class="ml-auto box-border px-16rpx py-10rpx text-sm text-muted border-1rpx border-solid border-transparent rounded-sm trans-border"
          hover-class="press-border-brand"
          :hover-stay-time="80"
          @tap="clearActive"
        >
          清空
        </view>
      </view>

      <!-- 空态 -->
      <view
        v-if="!activeCount"
        class="flex flex-col items-center my-120rpx text-base text-muted"
      >
        <wd-icon
          class-prefix="ri"
          :name="activeTab === 'favorites' ? 'bookmark-3-line' : 'time-line'"
          custom-class="mb-20rpx text-80rpx text-border"
        />
        <text>{{ activeTab === 'favorites' ? '还没有收藏文章' : '还没有阅读历史' }}</text>
        <text class="mt-12rpx text-sm text-muted">
          {{ activeTab === 'favorites' ? '在文章详情页点击收藏即可加入这里' : '打开文章后会自动记录阅读位置' }}
        </text>
      </view>

      <!-- 列表 -->
      <view
        v-else
        class="flex flex-col gap-20rpx"
      >
        <view
          v-for="item in displayList"
          :key="item.id"
          class="box-border flex items-center gap-20rpx p-20rpx border-1rpx border-solid border-border rounded-lg trans-border"
          hover-class="press-border-brand"
          :hover-stay-time="80"
          @tap="openItem(item)"
        >
          <view class="relative flex-center flex-shrink-0 w-176rpx h-116rpx overflow-hidden bg-line rounded-md">
            <wd-img
              v-if="item.cover"
              :src="item.cover"
              width="176rpx"
              height="116rpx"
              mode="aspectFill"
            />
            <view
              v-else
              class="flex-center w-full h-full bg-brand-soft"
            >
              <text class="text-44rpx font-bold leading-none text-brand">
                {{ coverFallback(item.title) }}
              </text>
            </view>
            <cover-badges
              :many-covers="item.manyCovers"
              :cover-count="item.coverCount"
              :travel-count="item.travelCount"
            />
          </view>
          <view class="flex flex-1 flex-col gap-10rpx min-w-0">
            <text class="line-clamp-2 overflow-hidden text-md font-600 leading-heading2 text-ink">
              {{ item.title }}
            </text>
            <view class="flex items-center gap-12rpx text-xs text-muted">
              <text>{{ item.publishedAt }}</text>
              <text>· {{ item.meta }}</text>
            </view>
            <view
              v-if="item.isHistory"
              class="w-full h-6rpx overflow-hidden rounded-3rpx bg-line"
            >
              <view
                class="h-full rounded-3rpx bg-brand"
                :style="{ width: `${Math.max(4, item.progress)}%` }"
              />
            </view>
          </view>
          <view
            class="box-border flex-shrink-0 flex-center w-56rpx h-56rpx text-muted border-1rpx border-solid border-transparent rounded-sm trans-border"
            hover-class="press-border-danger"
            :hover-stay-time="80"
            @tap.stop="removeItem(item.id)"
          >
            <wd-icon
              class-prefix="ri"
              name="delete-bin-line"
              custom-class="text-base"
            />
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
