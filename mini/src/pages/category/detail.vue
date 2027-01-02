<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { fetchCategoryContents } from '@/api/category'
import CoverBadges from '@/components/cover-badges/cover-badges.vue'
import Skeleton from '@/components/skeleton/skeleton.vue'
import { siteConfig } from '@/site.config'
import type { CategoryContent } from '@/types/category'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'

const themeClass = useThemeClass()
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

onShareAppMessage(() => {
  if (!slug.value) return defaultShareAppMessage('/pages/category/index')
  return {
    ...defaultShareAppMessage(`/pages/category/detail?slug=${encodeURIComponent(slug.value)}&name=${encodeURIComponent(title.value)}`),
    title: `${title.value} · ${siteConfig.siteName}`,
  }
})
onShareTimeline(() => ({
  ...defaultShareTimeline(slug.value ? `slug=${encodeURIComponent(slug.value)}&name=${encodeURIComponent(title.value)}` : ''),
  title: slug.value ? `${title.value} · ${siteConfig.siteName}` : undefined,
}))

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
  <view
    class="box-border w-full max-w-750px mx-auto min-h-screen bg-bg px-24rpx pt-40rpx pb-64rpx"
    :class="themeClass"
  >
    <!-- 标题 -->
    <view class="flex items-end justify-between mb-35rpx">
      <view class="flex flex-col">
        <text class="text-display font-bold tracking-snug text-ink">
          {{ title }}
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

    <view class="space-y-40rpx">
      <!-- 首屏加载骨架：与真实版式同构（图片分类双列 / 普通分类列表） -->
      <view v-if="loading && page === 0">
        <skeleton
          :type="isPhoto ? 'photo-grid' : 'article-list'"
          :rows="6"
        />
      </view>

      <!-- 图片分类：双列封面瀑布流 -->
      <view
        v-if="isPhoto && contents.length"
        class="flex gap-20rpx"
      >
        <view
          v-for="(col, ci) in columns"
          :key="ci"
          class="box-border flex-1 min-w-0 flex flex-col gap-20rpx"
          :class="ci === 0 ? 'pr-6rpx' : 'pl-6rpx'"
        >
          <view
            v-for="item in col"
            :key="item.id"
            class="relative overflow-hidden border-1rpx border-solid border-border rounded-lg trans-border"
            hover-class="press-border-brand"
            :hover-stay-time="80"
            @tap="goArticle(item)"
          >
            <view
              v-if="item.cover"
              class="relative w-full h-0 bg-line"
              :style="`padding-top:${coverRatio(item)};`"
            >
              <image
                :src="item.cover"
                mode="aspectFill"
                class="absolute top-0 left-0 block w-full h-full"
              />
            </view>
            <view
              v-else
              class="flex-center h-240rpx bg-brand-soft"
            >
              <text class="text-64rpx font-bold text-brand">
                {{ coverFallback(item.title) }}
              </text>
            </view>

            <cover-badges
              :many-covers="item.manyCovers"
              :cover-count="item.coverCount"
              :travel-count="item.travelCount"
            />

            <!-- 标题浮层：图片内部下方 -->
            <view class="absolute right-0 bottom-0 left-0 px-22rpx pt-40rpx pb-20rpx grad-photo60">
              <text class="block w-full overflow-hidden text-sm font-600 leading-heading2 text-white truncate">
                {{ item.title }}
              </text>
            </view>
          </view>
        </view>
      </view>

      <!-- 普通分类：标题列表 -->
      <view
        v-else-if="contents.length"
        class="overflow-hidden border-1rpx border-solid border-border rounded-lg"
      >
        <view
          v-for="(item, i) in contents"
          :key="item.id"
          class="flex items-center p-28rpx trans-bg text-muted"
          :class="i < contents.length - 1 ? 'hairline-b' : ''"
          hover-class="press-bg-line"
          :hover-stay-time="80"
          @tap="goArticle(item)"
        >
          <view class="relative flex-center flex-shrink-0 w-176rpx h-116rpx mr-22rpx overflow-hidden rounded-md bg-line">
            <wd-img
              v-if="item.cover"
              :src="item.cover"
              width="176rpx"
              height="116rpx"
              mode="aspectFill"
              custom-class="w-176rpx h-116rpx"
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
          <view class="flex-1 min-w-0">
            <text class="block overflow-hidden text-md font-600 leading-title text-ink truncate">
              {{ item.title }}
            </text>
            <text class="mt-8rpx text-xs text-muted">
              {{ item.publishedAt }}
            </text>
          </view>
          <wd-icon
            class-prefix="ri"
            name="arrow-right-s-line"
            custom-class="text-md text-muted"
          />
        </view>
      </view>

      <!-- 追加加载：骨架接在已有内容下方，版式同首屏 -->
      <view v-if="loading && page > 0">
        <skeleton
          :type="isPhoto ? 'photo-grid' : 'article-list'"
          :rows="2"
        />
      </view>

      <!-- 加载状态 -->
      <view
        v-else-if="finished && total > 0"
        class="flex items-center justify-center gap-12rpx !mt-56rpx"
      >
        <view class="w-32rpx h-2rpx bg-muted opacity-50" />
        <view class="w-32rpx h-2rpx bg-muted opacity-50" />
      </view>
      <view
        v-else-if="finished"
        class="text-sm text-muted text-center"
      >
        该分类暂无文章
      </view>
    </view>
  </view>
</template>
