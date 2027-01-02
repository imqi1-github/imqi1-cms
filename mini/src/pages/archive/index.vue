<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { fetchArchiveGroups } from '@/api/archive'
import Skeleton from '@/components/skeleton/skeleton.vue'
import type { ArchiveArticle, ArchiveMonthGroup } from '@/types/archive'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'

const themeClass = useThemeClass()
const archiveGroups = ref<ArchiveMonthGroup[]>([])
const loading = ref(true)
const loadingMore = ref(false)
const failed = ref(false)
const total = ref(0)
const page = ref(0)
const more = ref(true)

// 同一月份可能跨页返回，按月份标题合并到已有分组
function mergeGroups(groups: ArchiveMonthGroup[]) {
  for (const group of groups) {
    const last = archiveGroups.value[archiveGroups.value.length - 1]
    if (last && last.title === group.title) last.items.push(...group.items)
    else archiveGroups.value.push({ title: group.title, items: [...group.items] })
  }
}

async function loadMore() {
  if (loadingMore.value || !more.value) return
  loadingMore.value = true
  failed.value = false
  try {
    const result = await fetchArchiveGroups(page.value + 1)
    page.value += 1
    total.value = result.total
    more.value = result.more
    mergeGroups(result.groups)
  }
  catch (error) {
    console.error(error)
    failed.value = true
  }
  finally {
    loadingMore.value = false
    loading.value = false
  }
}

onLoad(() => {
  loadMore()
})
onReachBottom(loadMore)

onShareAppMessage(() => defaultShareAppMessage('/pages/archive/index'))
onShareTimeline(() => defaultShareTimeline())

function goArticle(item: ArchiveArticle) {
  uni.navigateTo({ url: `/pages/content/detail?id=${item.id}` })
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
          归档
        </text>
        <view class="w-56rpx h-6rpx mt-12rpx rounded-3rpx bg-brand" />
      </view>
      <text
        v-if="page > 0"
        class="mb-10rpx text-sm text-muted"
      >
        共 {{ total }} 篇文章
      </text>
    </view>

    <view class="space-y-48rpx">
      <!-- 加载 / 空态占位：避免时间线返回前布局跳动 -->
      <view v-if="loading && !failed">
        <skeleton
          type="timeline"
          :rows="6"
        />
      </view>
      <view
        v-else-if="failed && page === 0"
        class="text-base text-muted text-center"
        hover-class="press-dim-60"
        :hover-stay-time="80"
        @tap="loadMore"
      >
        归档加载失败，点击重试
      </view>
      <view
        v-else-if="!archiveGroups.length"
        class="text-base text-muted text-center"
      >
        还没有文章
      </view>

      <!-- 时间线 -->
      <view v-else>
        <view
          v-for="(group, gi) in archiveGroups"
          :key="group.title"
          class="relative"
          :class="gi < archiveGroups.length - 1 ? 'mb-36rpx' : ''"
        >
          <view class="relative z-2 flex items-center pr-16rpx pb-20rpx pl-8rpx">
            <text class="flex-1 text-lg font-bold tracking-snug text-ink">
              {{ group.title }}
            </text>
            <text class="text-xs text-muted">
              {{ group.items.length }} 篇
            </text>
          </view>

          <view class="relative z-2 overflow-hidden border-1rpx border-solid border-border rounded-lg">
            <view
              v-for="(item, i) in group.items"
              :key="item.id"
              class="flex items-center py-28rpx pr-28rpx pl-24rpx"
              :class="i < group.items.length - 1 ? 'hairline-b' : ''"
              hover-class="press-bg-line"
              :hover-stay-time="80"
              @tap="goArticle(item)"
            >
              <view class="w-72rpx flex-shrink-0 text-38rpx font-bold leading-none text-brand text-center">
                {{ item.day }}
              </view>
              <view class="flex items-center flex-1 min-w-0 ml-22rpx text-muted">
                <text class="flex-1 overflow-hidden text-md font-600 leading-title text-ink truncate">
                  {{ item.title }}
                </text>
                <wd-icon
                  class-prefix="ri"
                  name="arrow-right-s-line"
                  custom-class="text-md"
                />
              </view>
            </view>
          </view>
        </view>

        <view
          v-if="loadingMore || failed || more"
          class="py-32rpx text-center text-sm text-muted"
          :class="failed || more ? 'press-dim-60' : ''"
          hover-class="press-dim-60"
          :hover-stay-time="80"
          @tap="loadMore"
        >
          {{ loadingMore ? '加载中…' : failed ? '加载失败，点击重试' : '上滑加载更多' }}
        </view>
        <view
          v-else
          class="flex items-center justify-center gap-12rpx !mt-56rpx"
        >
          <view class="w-32rpx h-2rpx bg-muted opacity-50" />
          <view class="w-32rpx h-2rpx bg-muted opacity-50" />
        </view>
      </view>
    </view>
  </view>
</template>
