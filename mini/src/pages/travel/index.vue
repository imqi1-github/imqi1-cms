<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { fetchTravels } from '@/api/travel'
import Skeleton from '@/components/skeleton/skeleton.vue'
import type { TravelItem, TravelContent } from '@/types/travel'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'

const themeClass = useThemeClass()
const travels = ref<TravelItem[]>([])
const loading = ref(true)
const travelCount = computed(() => travels.value.length)

onShareAppMessage(() => defaultShareAppMessage('/pages/travel/index'))
onShareTimeline(() => defaultShareTimeline())

onLoad(async () => {
  try {
    travels.value = await fetchTravels()
  }
  catch (error) {
    console.error(error)
    uni.showToast({ title: '足迹加载失败', icon: 'none' })
  }
  finally {
    loading.value = false
  }
})

function goContent(content: TravelContent) {
  // 图片文章带 photo=1，详情页据此切换为图片版式，与图片分类进入一致
  const url = content.photo
    ? `/pages/content/detail?id=${content.id}&photo=1`
    : `/pages/content/detail?id=${content.id}`
  uni.navigateTo({ url })
}

// 无封面时的兜底文字：取地点名首字
function markOf(item: TravelItem) {
  return item.name.trim().charAt(0) || '📍'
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
          足迹
        </text>
        <view class="w-56rpx h-6rpx mt-12rpx rounded-3rpx bg-brand" />
      </view>
      <text
        v-if="!loading"
        class="mb-10rpx text-sm text-muted"
      >
        去过 {{ travelCount }} 个地方
      </text>
    </view>

    <view class="space-y-48rpx">
      <view v-if="loading">
        <skeleton
          type="travel"
          :rows="6"
        />
      </view>

      <!-- 空态 -->
      <view
        v-if="!loading && !travels.length"
        class="text-base text-muted text-center"
      >
        还没有足迹记录
      </view>

      <!-- 足迹列表 -->
      <view>
        <view
          v-for="item in travels"
          :key="item.id"
          class="mb-24rpx p-28rpx border-1rpx border-solid border-border rounded-lg"
        >
          <view class="flex items-center">
            <view class="relative flex-center w-104rpx h-104rpx mr-24rpx overflow-hidden rounded-lg bg-brand-soft flex-shrink-0">
              <wd-img
                v-if="item.cover"
                :src="item.cover"
                width="104rpx"
                height="104rpx"
                mode="aspectFill"
                custom-class="block w-104rpx h-104rpx"
              />
              <text
                v-else
                class="text-40rpx font-bold text-brand"
              >
                {{ markOf(item) }}
              </text>
            </view>
            <view class="flex-1 min-w-0">
              <text class="block overflow-hidden text-lg font-bold text-ink truncate">
                {{ item.name }}
              </text>
              <text
                v-if="item.desc"
                class="block overflow-hidden mt-12rpx text-sm leading-normal text-muted truncate"
              >
                {{ item.desc }}
              </text>
            </view>
          </view>

          <!-- 关联文章 -->
          <view
            v-if="item.contents.length"
            class="mt-20rpx pt-20rpx hairline-t"
          >
            <view
              v-for="content in item.contents"
              :key="content.id"
              class="flex items-center py-16rpx trans-opacity"
              hover-class="press-dim-60"
              :hover-stay-time="80"
              @tap="goContent(content)"
            >
              <wd-icon
                class-prefix="ri"
                :name="content.photo ? 'image-line' : 'file-text-line'"
                custom-class="mr-12rpx text-md text-muted flex-shrink-0"
              />
              <text class="flex-1 min-w-0 overflow-hidden text-md text-ink truncate">
                {{ content.title }}
              </text>
              <text class="ml-12rpx text-lg text-muted flex-shrink-0">
                ›
              </text>
            </view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
