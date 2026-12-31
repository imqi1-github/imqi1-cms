<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { fetchTravels } from '@/api/travel'
import Skeleton from '@/components/skeleton/skeleton.vue'
import type { TravelItem, TravelContent } from '@/types/travel'

const travels = ref<TravelItem[]>([])
const loading = ref(true)
const travelCount = computed(() => travels.value.length)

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
  <view class="page">
    <!-- 标题 -->
    <view class="title-bar">
      <view class="title-bar__main">
        <text class="title-bar__text">
          足迹
        </text>
        <view class="title-bar__accent" />
      </view>
      <text
        v-if="!loading"
        class="title-bar__sub"
      >
        去过 {{ travelCount }} 个地方
      </text>
    </view>

    <view
      v-if="loading"
      class="travel-list"
    >
      <skeleton
        type="travel"
        :rows="6"
      />
    </view>

    <!-- 空态 -->
    <view
      v-if="!loading && !travels.length"
      class="empty"
    >
      还没有足迹记录
    </view>

    <!-- 足迹列表 -->
    <view class="travel-list">
      <view
        v-for="item in travels"
        :key="item.id"
        class="travel-card"
      >
        <view class="travel-card__head">
          <view class="travel-card__mark">
            <wd-img
              v-if="item.cover"
              :src="item.cover"
              width="104rpx"
              height="104rpx"
              mode="aspectFill"
              custom-class="travel-card__cover"
            />
            <text
              v-else
              class="travel-card__mark-text"
            >
              {{ markOf(item) }}
            </text>
          </view>
          <view class="travel-card__body">
            <text class="travel-card__title">
              {{ item.name }}
            </text>
            <text
              v-if="item.desc"
              class="travel-card__desc"
            >
              {{ item.desc }}
            </text>
          </view>
        </view>

        <!-- 关联文章 -->
        <view
          v-if="item.contents.length"
          class="travel-card__contents"
        >
          <view
            v-for="content in item.contents"
            :key="content.id"
            class="travel-content"
            hover-class="travel-content--press"
            :hover-stay-time="80"
            @tap="goContent(content)"
          >
            <wd-icon
              class-prefix="ri"
              :name="content.photo ? 'image-line' : 'file-text-line'"
              custom-class="travel-post__icon"
            />
            <text class="travel-post__title">
              {{ content.title }}
            </text>
            <text class="travel-post__arrow">
              ›
            </text>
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

/* ===== 空态 ===== */
.empty {
  padding: 120rpx 0;
  font-size: var(--fs-base);
  color: var(--muted);
  text-align: center;
}

/* ===== 足迹列表 ===== */
.travel-list {
  padding: 40rpx 24rpx 0;
}

.travel-card {
  margin-bottom: 24rpx;
  padding: 28rpx;
  border: 1rpx solid var(--border);
  border-radius: var(--r-lg);
  background: var(--card);
}

.travel-card__head {
  display: flex;
  align-items: center;
}

.travel-card__mark {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 104rpx;
  height: 104rpx;
  margin-right: 24rpx;
  overflow: hidden;
  border-radius: var(--r-lg);
  background: var(--brand-soft);
  flex-shrink: 0;
}

.travel-card__mark-text {
  font-size: 40rpx;
  font-weight: 700;
  color: var(--brand);
}

:deep(.travel-card__cover) {
  display: block;
  width: 104rpx;
  height: 104rpx;
}

.travel-card__body {
  flex: 1;
  min-width: 0;
}

.travel-card__title {
  display: block;
  overflow: hidden;
  font-size: var(--fs-lg);
  font-weight: 700;
  color: var(--ink);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.travel-card__desc {
  display: block;
  overflow: hidden;
  margin-top: 12rpx;
  font-size: var(--fs-sm);
  line-height: 1.5;
  color: var(--muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ===== 关联文章 ===== */
.travel-card__contents {
  margin-top: 20rpx;
  padding-top: 20rpx;
  border-top: 1rpx solid var(--line);
}

.travel-content {
  display: flex;
  align-items: center;
  padding: 16rpx 0;
  transition: opacity 0.15s ease;

  &--press {
    opacity: 0.6;
  }
}

:deep(.travel-post__icon) {
  margin-right: 12rpx;
  font-size: var(--fs-md);
  color: var(--muted);
  flex-shrink: 0;
}

.travel-post__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: var(--fs-md);
  color: var(--ink);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.travel-post__arrow {
  margin-left: 12rpx;
  font-size: var(--fs-lg);
  color: var(--muted);
  flex-shrink: 0;
}
</style>
