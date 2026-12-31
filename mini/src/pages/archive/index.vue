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
  <view class="page">
    <!-- 标题 -->
    <view class="title-bar">
      <view class="title-bar__main">
        <text class="title-bar__text">
          归档
        </text>
        <view class="title-bar__accent" />
      </view>
      <text
        v-if="!loading"
        class="title-bar__sub"
      >
        共 {{ articleCount }} 篇文章
      </text>
    </view>

    <!-- 加载 / 空态占位：避免时间线返回前布局跳动 -->
    <view
      v-if="loading"
      class="timeline"
    >
      <skeleton
        type="timeline"
        :rows="6"
      />
    </view>
    <view
      v-else-if="!archiveGroups.length"
      class="state"
    >
      还没有文章
    </view>

    <!-- 时间线 -->
    <view
      v-else
      class="timeline"
    >
      <view
        v-for="group in archiveGroups"
        :key="group.title"
        class="month"
      >
        <view class="month__head">
          <text class="month__title">
            {{ group.title }}
          </text>
          <text class="month__count">
            {{ group.items.length }} 篇
          </text>
        </view>

        <view class="month__body">
          <view
            v-for="(item, i) in group.items"
            :key="item.id"
            class="article"
            hover-class="article--press"
            :hover-stay-time="80"
            :class="{ 'article--last': i === group.items.length - 1 }"
            @tap="goArticle(item)"
          >
            <view class="article__day">
              {{ item.day }}
            </view>
            <view class="article__content">
              <text class="article__title">
                {{ item.title }}
              </text>
              <wd-icon
                class-prefix="ri"
                name="arrow-right-s-line"
                custom-class="article__arrow"
              />
            </view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.page {
  min-height: 100vh;
  background: var(--bg);
  padding-bottom: 20rpx;
}

/* ===== 标题 ===== */
.title-bar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding: 40rpx 24rpx 8rpx;
}

.title-bar__text {
  font-size: var(--fs-display);
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink);
}

.title-bar__sub {
  padding-bottom: 10rpx;
  font-size: var(--fs-sm);
  color: var(--muted);
}

/* 加载 / 空态占位 */
.state {
  padding: 120rpx 0;
  font-size: var(--fs-base);
  color: var(--muted);
  text-align: center;
}

/* ===== 时间线 ===== */
.timeline {
  padding: 40rpx 24rpx 0;
}

.month {
  position: relative;
}

.month:not(:last-child) {
  margin-bottom: 36rpx;
}

.month__head {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  padding: 0 16rpx 20rpx 8rpx;
}

.month__title {
  flex: 1;
  font-size: var(--fs-lg);
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink);
}

.month__count {
  font-size: var(--fs-xs);
  color: var(--muted);
}

.month__body {
  position: relative;
  z-index: 1;
  overflow: hidden;
  border: 1rpx solid var(--border);
  border-radius: var(--r-lg);
  background: var(--card);
}

.article {
  display: flex;
  align-items: center;
  padding: 28rpx 28rpx 28rpx 24rpx;

  &--press {
    background: var(--line);
  }
}

.article:not(.article--last) {
  border-bottom: 1rpx solid var(--line);
}

.article__day {
  width: 72rpx;
  flex-shrink: 0;
  font-size: 38rpx;
  font-weight: 700;
  line-height: 1;
  color: var(--brand);
  text-align: center;
}

.article__content {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  margin-left: 22rpx;
  color: var(--muted);
}

:deep(.article__arrow) {
  font-size: var(--fs-md);
}

.article__title {
  flex: 1;
  overflow: hidden;
  font-size: var(--fs-md);
  font-weight: 600;
  line-height: 1.45;
  color: var(--ink);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
