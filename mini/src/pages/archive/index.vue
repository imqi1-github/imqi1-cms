<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { fetchArchiveGroups } from '@/api/archive'
import Skeleton from '@/components/skeleton/skeleton.vue'
import type { ArchiveArticle, ArchiveMonthGroup } from '@/types/archive'

const archiveGroups = ref<ArchiveMonthGroup[]>([])
const loading = ref(true)
const articleCount = computed(() => archiveGroups.value.reduce((total, group) => total + group.items.length, 0))

onLoad(async () => {
  try {
    archiveGroups.value = await fetchArchiveGroups()
  }
  catch (error) {
    console.error(error)
    uni.showToast({ title: '归档加载失败', icon: 'none' })
  }
  finally {
    loading.value = false
  }
})

function goArticle(item: ArchiveArticle) {
  uni.navigateTo({ url: `/pages/content/detail?id=${item.id}` })
}
</script>

<template>
  <view class="box-border w-full max-w-750px mx-auto min-h-screen bg-bg px-24rpx pt-40rpx pb-20rpx space-y-48rpx">
    <!-- 标题 -->
    <view class="flex items-end justify-between">
      <view class="flex flex-col">
        <text class="text-display font-bold tracking-snug text-ink">
          归档
        </text>
        <view class="w-56rpx h-6rpx mt-12rpx rounded-3rpx bg-brand" />
      </view>
      <text
        v-if="!loading"
        class="mb-10rpx text-sm text-muted"
      >
        共 {{ articleCount }} 篇文章
      </text>
    </view>

    <!-- 加载 / 空态占位：避免时间线返回前布局跳动 -->
    <view v-if="loading">
      <skeleton
        type="timeline"
        :rows="6"
      />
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

        <view class="relative z-2 overflow-hidden border-1rpx border-solid border-border rounded-lg bg-card">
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
    </view>
  </view>
</template>
