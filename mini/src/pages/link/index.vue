<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { fetchLinks } from '@/api/link'
import Skeleton from '@/components/skeleton/skeleton.vue'
import type { LinkItem } from '@/types/link'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'

const themeClass = useThemeClass()
const links = ref<LinkItem[]>([])
const loading = ref(true)
const linkCount = computed(() => links.value.length)

onShareAppMessage(() => defaultShareAppMessage('/pages/link/index'))
onShareTimeline(() => defaultShareTimeline())

onLoad(async () => {
  try {
    links.value = await fetchLinks()
  }
  catch (error) {
    console.error(error)
    uni.showToast({ title: '链接加载失败', icon: 'none' })
  }
  finally {
    loading.value = false
  }
})

// 小程序无法直接打开外部网页，点击复制网址。
function copyUrl(item: LinkItem) {
  uni.setClipboardData({
    data: item.url,
    success: () => uni.showToast({ title: '网址已复制', icon: 'none' }),
  })
}

// 无头像时的兜底文字：取昵称首字
function markOf(item: LinkItem) {
  return item.name.trim().charAt(0) || '#'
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
          链接
        </text>
        <view class="w-56rpx h-6rpx mt-12rpx rounded-3rpx bg-brand" />
      </view>
      <text
        v-if="!loading"
        class="mb-10rpx text-sm text-muted"
      >
        共 {{ linkCount }} 个
      </text>
    </view>

    <view class="space-y-48rpx">
      <view v-if="loading">
        <skeleton
          type="avatars"
          :rows="12"
        />
      </view>

      <!-- 空态 -->
      <view
        v-if="!loading && !links.length"
        class="text-base text-muted text-center"
      >
        还没有链接
      </view>

      <!-- 两列链接 -->
      <view class="flex flex-wrap">
        <view
          v-for="item in links"
          :key="item.key"
          class="box-border flex flex-col items-center w-p50 p-8rpx border-1rpx border-solid border-transparent rounded-lg trans-border"
          hover-class="press-border-brand"
          :hover-stay-time="80"
          @tap="copyUrl(item)"
        >
          <view class="flex-center w-88rpx h-88rpx overflow-hidden rounded-full">
            <wd-img
              v-if="item.avatar"
              :src="item.avatar"
              width="88rpx"
              height="88rpx"
              mode="aspectFill"
              custom-class="block w-88rpx h-88rpx rounded-full"
            />
            <text
              v-else
              class="text-xl font-bold text-ink"
            >
              {{ markOf(item) }}
            </text>
          </view>
          <text class="max-w-full mt-16rpx overflow-hidden text-md font-bold text-ink truncate">
            {{ item.name }}
          </text>
          <text class="max-w-full mt-6rpx overflow-hidden text-xs text-muted truncate">
            {{ item.url }}
          </text>
        </view>
      </view>
    </view>
  </view>
</template>
