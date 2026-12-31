<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onReachBottom } from '@dcloudio/uni-app'
import { fetchCategoryContents } from '@/api/category'
import Skeleton from '@/components/skeleton/skeleton.vue'
import { siteConfig } from '@/site.config'
import type { CategoryContent } from '@/types/category'

const slug = ref('')
const title = ref('分类')
const contents = ref<CategoryContent[]>([])
const total = ref(0)
const page = ref(0)
const totalPages = ref(1)
const loading = ref(false)
const finished = computed(() => page.value >= totalPages.value)

// 是否图片分类：由小程序自行配置的 slug 列表判定，与后端解耦
const isPhoto = computed(() => siteConfig.category.photoCategorySlugs.includes(slug.value))

// 双列瀑布流：按累计高度把文章分到较矮的一列，减少两列落差
const columns = computed(() => {
  const left: CategoryContent[] = []
  const right: CategoryContent[] = []
  let leftH = 0
  let rightH = 0

  for (const content of contents.value) {
    // 用封面宽高比估算相对高度，缺失时按 3:4 竖图估
    const ratio = content.coverWidth && content.coverHeight
      ? content.coverHeight / content.coverWidth
      : 4 / 3

    if (leftH <= rightH) {
      left.push(content)
      leftH += ratio
    }
    else {
      right.push(content)
      rightH += ratio
    }
  }

  return [left, right]
})

async function loadMore() {
  if (loading.value || finished.value) return

  loading.value = true
  try {
    const next = page.value + 1
    const data = await fetchCategoryContents(slug.value, next, siteConfig.category.pageSize)

    contents.value.push(...data.contents)
    page.value = data.pagination.page
    totalPages.value = data.pagination.totalPages
    total.value = data.pagination.total
  }
  catch (error) {
    console.error(error)
    uni.showToast({ title: '文章加载失败', icon: 'none' })
  }
  finally {
    loading.value = false
  }
}

// 安全解码 query 值：微信小程序 onLoad 的 options 不会自动 decode（uni-app 在 H5 端才自动），
// 调用方 encode 一次后这里拿到的是编码串（%E5%B0%8F...），直接展示会显示成百分号。
// 但个别 name 可能含字面 %（如 "100%"），decodeURIComponent 会抛 URIError，故 catch 回退原值。
function decodeQuery(v?: string): string {
  if (!v) return ''
  // 微信小程序 onLoad 的 options 是否已解码在微信端不统一，调用方又仅 encode 一次；
  // 故逐次解码直到无变化（最多3次），兼容「已解码」「仅编码一次」甚至「双重编码」。
  // 含字面 %（如 "100%"）的名字 decodeURIComponent 会抛错，catch 时回退当前值。
  let cur = v
  for (let i = 0; i < 3; i++) {
    let next: string
    try { next = decodeURIComponent(cur) } catch { break }
    if (next === cur) break
    cur = next
  }
  return cur
}

onLoad((query) => {
  slug.value = decodeQuery(query?.slug)
  if (query?.name) {
    title.value = decodeQuery(query.name)
    uni.setNavigationBarTitle({ title: title.value })
  }

  if (!slug.value) {
    uni.showToast({ title: '分类不存在', icon: 'none' })
    return
  }

  loadMore()
})

onReachBottom(() => {
  loadMore()
})

function goArticle(item: CategoryContent) {
  // 图片分类进入时带 photo=1，详情页据此切换为「大图在上、信息在下」的图片版式
  const url = isPhoto.value
    ? `/pages/content/detail?id=${item.id}&photo=1`
    : `/pages/content/detail?id=${item.id}`
  uni.navigateTo({ url })
}

function coverFallback(text: string) {
  return text.trim().charAt(0) || '?'
}

// 加载前的占位高度：以百分比 padding-top 撑起（高/宽），小程序兼容性优于 aspect-ratio。
// 缺失宽高时按 1:1 占位。
function coverRatio(item: CategoryContent) {
  if (item.coverWidth && item.coverHeight) {
    const ratio = (item.coverHeight / item.coverWidth) * 100
    return `${ratio.toFixed(2)}%`
  }
  return '100%'
}
</script>

<template>
  <view class="page">
    <!-- 标题 -->
    <view class="title-bar">
      <view class="title-bar__main">
        <text class="title-bar__text">
          {{ title }}
        </text>
        <view class="title-bar__accent" />
      </view>
      <text
        v-if="page > 0"
        class="title-bar__sub"
      >
        共 {{ total }} 篇文章
      </text>
    </view>

    <!-- 首屏加载骨架：与真实版式同构（图片分类双列 / 普通分类列表） -->
    <view
      v-if="loading && page === 0"
      :class="isPhoto ? 'waterfall-skeleton' : 'detail-skeleton'"
    >
      <skeleton
        :type="isPhoto ? 'grid' : 'list'"
        :rows="6"
      />
    </view>

    <!-- 图片分类：双列封面瀑布流 -->
    <view
      v-if="isPhoto"
      class="waterfall"
    >
      <view
        v-for="(col, ci) in columns"
        :key="ci"
        class="waterfall__col"
      >
        <view
          v-for="item in col"
          :key="item.id"
          class="photo-card"
          hover-class="photo-card--press"
          :hover-stay-time="80"
          @tap="goArticle(item)"
        >
          <view
            v-if="item.cover"
            class="photo-card__frame"
            :style="`padding-top:${coverRatio(item)};`"
          >
            <image
              :src="item.cover"
              mode="aspectFill"
              class="photo-card__img"
            />
          </view>
          <view
            v-else
            class="photo-card__fallback"
          >
            <text class="photo-card__char">
              {{ coverFallback(item.title) }}
            </text>
          </view>

          <!-- 多图角标 -->
          <view
            v-if="item.coverCount > 1"
            class="photo-card__count"
          >
            <wd-icon
              class-prefix="ri"
              name="image-line"
              custom-class="photo-card__count-icon"
            />
            <text class="photo-card__count-text">
              {{ item.coverCount }}
            </text>
          </view>

          <!-- 标题浮层：图片内部下方 -->
          <view class="photo-card__overlay">
            <text class="photo-card__title">
              {{ item.title }}
            </text>
          </view>
        </view>
      </view>
    </view>

    <!-- 普通分类：标题列表 -->
    <view
      v-else
      class="content-list"
    >
      <view
        v-for="item in contents"
        :key="item.id"
        class="content-item"
        hover-class="content-item--press"
        :hover-stay-time="80"
        @tap="goArticle(item)"
      >
        <wd-img
          v-if="item.cover"
          :src="item.cover"
          width="96rpx"
          height="96rpx"
          mode="aspectFill"
          custom-class="content-item__cover"
        />
        <view class="content-item__body">
          <text class="content-item__title">
            {{ item.title }}
          </text>
          <text class="content-item__time">
            {{ item.publishedAt }}
          </text>
        </view>
        <wd-icon
          class-prefix="ri"
          name="arrow-right-s-line"
          custom-class="content-item__arrow"
        />
      </view>
    </view>

    <!-- 追加加载：骨架接在已有内容下方，版式同首屏 -->
    <view
      v-if="loading && page > 0"
      :class="isPhoto ? 'waterfall-skeleton' : 'detail-skeleton'"
    >
      <skeleton
        :type="isPhoto ? 'grid' : 'list'"
        :rows="2"
      />
    </view>

    <!-- 加载状态 -->
    <view
      v-else-if="finished"
      class="loadmore"
    >
      <text v-if="total > 0">
        没有更多了
      </text>
      <text v-else-if="finished && total === 0">
        该分类暂无文章
      </text>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.page {
  min-height: 100vh;
  padding-bottom: 40rpx;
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

/* ===== 图片分类：瀑布流 ===== */
.waterfall {
  display: flex;
  padding: 32rpx 16rpx 0;
  gap: 20rpx;
}

.waterfall__col {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 20rpx;
}

.photo-card {
  position: relative;
  overflow: hidden;
  border: 1rpx solid var(--border);
  border-radius: var(--r-lg);
  background: var(--card);
  transition: transform 0.15s ease;

  &--press {
    opacity: 0.9;
  }
}

/* 图片占位框：用 padding-top 百分比撑出封面比例，加载中为纯色块，不塌陷 */
.photo-card__frame {
  position: relative;
  width: 100%;
  height: 0;
  background: var(--line);
}

.photo-card__img {
  position: absolute;
  top: 0;
  left: 0;
  display: block;
  width: 100%;
  height: 100%;
}

.photo-card__fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 240rpx;
  background: var(--brand-soft);
}

.photo-card__char {
  font-size: 64rpx;
  font-weight: 700;
  color: var(--brand);
}

/* 多图角标 */
.photo-card__count {
  position: absolute;
  top: 16rpx;
  right: 16rpx;
  display: flex;
  align-items: center;
  padding: 6rpx 14rpx;
  border-radius: var(--r-pill);
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(4rpx);
}

.photo-card__count-text {
  margin-left: 6rpx;
  font-size: var(--fs-xs);
  font-weight: 600;
  line-height: 1;
  color: #fff;
}

:deep(.photo-card__count-icon) {
  font-size: var(--fs-xs);
  color: #fff;
}

/* 标题浮层：贴在图片内部底部 */
.photo-card__overlay {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  padding: 40rpx 22rpx 20rpx;
  background: linear-gradient(180deg, transparent 0%, rgba(0, 0, 0, 0.6) 100%);
}

.photo-card__title {
  display: block;
  width: 100%;
  overflow: hidden;
  font-size: var(--fs-sm);
  font-weight: 600;
  line-height: 1.4;
  color: #fff;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ===== 普通分类：标题列表 ===== */
.content-list {
  margin: 32rpx 24rpx 0;
  overflow: hidden;
  border: 1rpx solid var(--border);
  border-radius: var(--r-lg);
  background: var(--card);
}

.content-item {
  display: flex;
  align-items: center;
  padding: 28rpx;
  transition: background-color 0.15s ease;
  color: var(--muted);

  &:not(:last-child) {
    border-bottom: 1rpx solid var(--line);
  }

  &--press {
    background: var(--line);
  }
}

.content-item__body {
  flex: 1;
  min-width: 0;
}

:deep(.content-item__cover) {
  flex-shrink: 0;
  width: 96rpx;
  height: 96rpx;
  margin-right: 22rpx;
  overflow: hidden;
  border-radius: var(--r-sm);
  background: var(--line);
}

.content-item__title {
  display: block;
  overflow: hidden;
  font-size: var(--fs-md);
  font-weight: 600;
  line-height: 1.45;
  color: var(--ink);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.content-item__time {
  margin-top: 8rpx;
  font-size: var(--fs-xs);
  color: var(--muted);
}

:deep(.content-item__arrow) {
  font-size: var(--fs-md);
  color: var(--muted);
}

/* ===== 加载状态 ===== */
.detail-skeleton {
  margin: 32rpx 24rpx 0;
}

.waterfall-skeleton {
  padding: 32rpx 16rpx 0;
}

.loadmore {
  padding: 36rpx 0 16rpx;
  font-size: var(--fs-sm);
  color: var(--muted);
  text-align: center;
}

/* ===== 其他 ===== */
.wd-icon-picture {
  font-size: var(--fs-xs);
  color: #fff;
}
</style>
