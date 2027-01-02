<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { onHide, onLoad, onPageScroll, onReachBottom, onShareAppMessage, onShareTimeline, onUnload } from '@dcloudio/uni-app'
import { fetchContentDetail, fetchLikes, sendLike } from '@/api/content'
import CommentSection from '@/components/comment-section/comment-section.vue'
import ContentShare from '@/components/content-share/content-share.vue'
import CoverBadges from '@/components/cover-badges/cover-badges.vue'
import MarkdownNodes from '@/components/markdown-nodes/markdown-nodes.vue'
import Skeleton from '@/components/skeleton/skeleton.vue'
import LivePhoto from '@/components/live-photo/live-photo.vue'
import type { CommentSectionExpose } from '@/types/comment'
import type { ContentTag, LikeState, ContentDetail, ContentCategory, ContentCover, RelatedContent } from '@/types/content'
import type { MarkdownBlock } from '@/types/markdown'
import type { ReadingArticle } from '@/types/reading'
import { previewImageWithSave } from '@/utils/image'
import { parseMarkdown } from '@/utils/markdown'
import { isLivePhoto } from '@/utils/live-photo'
import { isFavorite, loadReadingPosition, recordHistory, saveReadingPosition, toggleFavorite } from '@/utils/reading'
import { defaultShareAppMessage } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'

const themeClass = useThemeClass()
const content = ref<ContentDetail | null>(null)
const loading = ref(true)
const error = ref('')
// 是否图片版式：从图片分类进入时 URL 带 photo=1，大图在上、信息在下
const isPhoto = ref(false)
// 满屏封面高度：用系统可用高度而非 100vh，避免把导航栏也算进去导致底部标题被截掉
const heroHeight = ref('100vh')
let viewportHeight = 0
try {
  const { windowHeight } = uni.getWindowInfo()
  if (windowHeight) {
    heroHeight.value = `${windowHeight}px`
    viewportHeight = windowHeight
  }
}
catch {}

const contentId = ref(0)
const favorite = ref(false)
const shareOpen = ref(false)
const commentSectionRef = ref<CommentSectionExpose | null>(null)
const resumeReading = ref(false)
let contentHeight = 0
let currentScrollTop = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined
let restored = false

const blocks = computed<MarkdownBlock[]>(() =>
  content.value ? parseMarkdown(content.value.content) : [],
)

// 正文是否有内容：为空时头部不显示分隔用的下边框
const hasContent = computed(() => blocks.value.length > 0)

const likes = ref<LikeState | null>(null)
const liking = ref(false)
const tocOpen = ref(false)
const headingIndex = ref(-1)
const toc = computed(() => content.value?.showToc
  ? blocks.value.flatMap((block, index) => block.type === 'heading'
      ? [{ index, level: block.level, title: block.spans.map(span => span.text).join('') }]
      : [])
  : [])

function jump(index: number) {
  tocOpen.value = false
  nextTick(() => {
    headingIndex.value = index
  })
}

function goTag(tag: ContentTag) {
  uni.navigateTo({ url: '/pages/discover/index?tag=' + tag.mid + '&name=' + encodeURIComponent(tag.name) })
}

async function like() {
  if (liking.value || likes.value?.liked) return
  liking.value = true
  try {
    likes.value = await sendLike(contentId.value)
    if (!likes.value.liked) uni.showToast({ title: '请稍后再试', icon: 'none' })
  }
  catch {
    uni.showToast({ title: '点赞失败，请重试', icon: 'none' })
  }
  finally {
    liking.value = false
  }
}

function readingArticle(): ReadingArticle | null {
  const item = content.value
  if (!item) return null
  return {
    id: item.id,
    title: item.title,
    cover: item.cover,
    coverCount: item.covers.length,
    manyCovers: item.manyCovers,
    travelCount: item.travels.length,
    publishedAt: item.publishedAt,
    photo: isPhoto.value,
  }
}

function toggleFavoriteState() {
  const article = readingArticle()
  if (!article) return
  favorite.value = toggleFavorite(article)
  uni.showToast({ title: favorite.value ? '已收藏' : '已取消收藏', icon: 'none' })
}

function measureArticleHeight() {
  uni.createSelectorQuery().select('#article-root').boundingClientRect((rect) => {
    const height = (rect as { height?: number } | null)?.height
    if (height) contentHeight = height
  }).exec()
}

function computeProgress(scrollTop: number) {
  if (contentHeight <= 0 || viewportHeight <= 0) return 0
  const max = contentHeight - viewportHeight
  if (max <= 0) return scrollTop > 0 ? 100 : 0
  return Math.min(100, Math.max(0, Math.round((scrollTop / max) * 100)))
}

function flushReadingPosition() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = undefined
  }
  if (!content.value || !contentId.value) return
  saveReadingPosition(contentId.value, currentScrollTop, computeProgress(currentScrollTop))
}

function handlePageScroll(e: { scrollTop: number }) {
  if (!content.value) return
  currentScrollTop = e.scrollTop
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flushReadingPosition, 400)
}

function restoreReadingPosition() {
  if (!resumeReading.value || restored || !contentId.value) return
  const position = loadReadingPosition(contentId.value)
  if (!position || position.scrollTop <= 0) return
  restored = true
  setTimeout(() => {
    uni.pageScrollTo({ scrollTop: position.scrollTop, duration: 0 })
    currentScrollTop = position.scrollTop
  }, 80)
}

async function load(id: number) {
  loading.value = true
  error.value = ''
  try {
    content.value = await fetchContentDetail(id)
    favorite.value = isFavorite(id)
    const article = readingArticle()
    if (article) recordHistory(article)
    if (content.value.likesEnabled) {
      fetchLikes(id).then((state) => {
        if (!likes.value) likes.value = state
      }).catch(() => {})
    }
    if (content.value.title) {
      uni.setNavigationBarTitle({ title: content.value.title })
    }
    nextTick(() => {
      setTimeout(() => {
        measureArticleHeight()
        restoreReadingPosition()
      }, 120)
    })
  }
  catch (e) {
    console.error(e)
    error.value = e instanceof Error ? e.message : '文章加载失败'
  }
  finally {
    loading.value = false
  }
}

onLoad((query) => {
  // 兼容两种入口：页面内跳转传 id；微信小程序码经 scene 传 cid（微信解码后给到 query.scene）
  const raw = query?.id ?? query?.scene ?? ''
  const id = Number(raw)
  if (!id || !Number.isInteger(id) || id <= 0) {
    loading.value = false
    error.value = '文章不存在'
    return
  }
  isPhoto.value = query?.photo === '1'
  resumeReading.value = query?.resume === '1'
  contentId.value = id
  load(id)
})

onPageScroll(handlePageScroll)
onReachBottom(() => commentSectionRef.value?.loadMore())
onHide(flushReadingPosition)
onUnload(flushReadingPosition)

onShareAppMessage(() => {
  const item = content.value
  const params = [`id=${contentId.value}`]
  if (isPhoto.value) params.push('photo=1')
  return {
    title: item?.title || defaultShareAppMessage().title,
    path: `/pages/content/detail?${params.join('&')}`,
    imageUrl: item?.cover || undefined,
  }
})

onShareTimeline(() => {
  const item = content.value
  const params = [`id=${contentId.value}`]
  if (isPhoto.value) params.push('photo=1')
  return {
    title: item?.title || defaultShareAppMessage().title,
    query: params.join('&'),
    imageUrl: item?.cover || undefined,
  }
})

// 图片版式下用于轮播的封面列表；兜底用首图，避免 covers 为空但有单封面
const galleryCovers = computed<ContentCover[]>(() => {
  if (!content.value) return []
  if (content.value.covers.length) return content.value.covers
  return content.value.cover ? [{ url: content.value.cover, title: '' }] : []
})

function previewCover(index: number) {
  const urls = galleryCovers.value.map(item => item.url)
  if (!urls.length) return
  previewImageWithSave(urls, urls[index])
}

function previewImage(src: string) {
  previewImageWithSave([src], src)
}

function goCategory(cat: ContentCategory) {
  if (!cat.slug) return
  const url = `/pages/category/detail?slug=${encodeURIComponent(cat.slug)}&name=${encodeURIComponent(cat.name)}`
  uni.navigateTo({ url })
}

function goTravel() {
  uni.navigateTo({ url: '/pages/travel/index' })
}

function goRelated(item: RelatedContent) {
  const url = item.photo
    ? `/pages/content/detail?id=${item.id}&photo=1`
    : `/pages/content/detail?id=${item.id}`
  uni.navigateTo({ url })
}

function relatedFallback(title: string) {
  return title.trim().charAt(0) || '?'
}
</script>

<template>
  <view
    id="article-root"
    class="box-border w-full max-w-750px mx-auto min-h-screen bg-bg space-y-35rpx"
    :class="[isPhoto && content ? 'px-40rpx pb-64rpx' : 'px-40rpx pt-40rpx pb-64rpx', themeClass]"
  >
    <!-- 加载 / 错误态 -->
    <view v-if="loading">
      <skeleton
        :type="isPhoto ? 'detail-photo' : 'detail'"
        :rows="8"
      />
    </view>
    <view
      v-else-if="error"
      class="text-base text-muted text-center"
    >
      {{ error }}
    </view>

    <template v-else-if="content">
      <!-- 图片版式头部：封面占满屏宽在上，标题/描述/分类在下 -->
      <template v-if="isPhoto">
        <!-- 多图轮播 -->
        <swiper
          v-if="galleryCovers.length > 1"
          class="photo-hero"
          :style="{ height: heroHeight }"
          :indicator-dots="true"
          indicator-color="rgba(255,255,255,0.4)"
          indicator-active-color="#fff"
          :circular="true"
        >
          <swiper-item
            v-for="(item, ci) in galleryCovers"
            :key="ci"
          >
            <live-photo
              v-if="isLivePhoto(item.url)"
              class="w-full h-full"
              :src="item.url"
              :alt="item.title"
              mode="aspectFill"
              :fill="true"
            />
            <image
              v-else
              class="w-full h-full"
              :src="item.url"
              mode="aspectFill"
              @tap="previewCover(ci)"
            />
            <view
              class="absolute right-0 bottom-0 left-0 px-40rpx pb-40rpx grad-photo60"
              :class="item.title ? 'pt-64rpx' : 'pt-96rpx'"
            >
              <text
                v-if="item.title"
                class="block text-md leading-normal text-white"
              >
                {{ item.title }}
              </text>
            </view>
          </swiper-item>
        </swiper>
        <!-- 单图 -->
        <live-photo
          v-else-if="galleryCovers.length === 1 && isLivePhoto(galleryCovers[0].url)"
          class="photo-hero"
          :style="{ height: heroHeight }"
          :src="galleryCovers[0].url"
          :alt="galleryCovers[0].title"
          mode="aspectFill"
          :fill="true"
        />
        <image
          v-else-if="galleryCovers.length === 1"
          class="photo-hero"
          :style="{ height: heroHeight }"
          :src="galleryCovers[0].url"
          mode="aspectFill"
          @tap="previewCover(0)"
        />

        <view
          class="flex flex-col"
          :class="hasContent ? 'hairline-b' : ''"
        >
          <text class="block mt-32rpx text-2xl font-bold leading-heading text-ink">
            {{ content.title }}
          </text>
          <text
            v-if="content.description"
            class="block mt-16rpx text-md leading-relaxed text-muted"
          >
            {{ content.description }}
          </text>
          <text class="block mt-16rpx mb-24rpx text-sm text-muted">
            {{ content.publishedAt }}
          </text>

          <view
            v-if="content.categories.length || content.tags.length"
            class="flex flex-wrap items-center gap-16rpx mb-24rpx"
          >
            <text
              v-for="cat in content.categories"
              :key="cat.mid"
              class="px-22rpx py-8rpx text-sm leading-heading2 text-brand bg-cat-tag rounded-pill"
              @tap="goCategory(cat)"
            >
              {{ cat.name }}
            </text>
            <text
              v-for="tag in content.tags"
              :key="`tag-${tag.mid}`"
              class="text-sm leading-heading2 text-muted"
              @tap="goTag(tag)"
            >
              #{{ tag.name }}
            </text>
          </view>
        </view>
      </template>

      <!-- 普通版式头部：封面在标题上方，多图用轮播（尺寸同单封面） -->
      <view
        v-else
      >
        <!-- 多图轮播 -->
        <swiper
          v-if="galleryCovers.length > 1"
          class="block w-full h-320rpx mb-28rpx overflow-hidden rounded-md bg-line"
          :indicator-dots="true"
          indicator-color="rgba(255,255,255,0.4)"
          indicator-active-color="#fff"
          :circular="true"
        >
          <swiper-item
            v-for="(item, ci) in galleryCovers"
            :key="ci"
          >
            <live-photo
              v-if="isLivePhoto(item.url)"
              class="w-full h-full"
              :src="item.url"
              :alt="item.title"
              mode="aspectFill"
              :fill="true"
            />
            <image
              v-else
              class="w-full h-full"
              :src="item.url"
              mode="aspectFill"
              @tap="previewCover(ci)"
            />
            <view
              class="absolute right-0 bottom-0 left-0 px-28rpx pb-20rpx grad-photo60"
              :class="item.title ? 'pt-48rpx' : 'pt-64rpx'"
            >
              <text
                v-if="item.title"
                class="block overflow-hidden text-sm leading-heading2 text-white truncate"
              >
                {{ item.title }}
              </text>
            </view>
          </swiper-item>
        </swiper>
        <!-- 单图 -->
        <live-photo
          v-else-if="content.cover && isLivePhoto(content.cover)"
          class="block w-full h-320rpx mb-28rpx overflow-hidden rounded-md bg-line"
          :src="content.cover"
          mode="aspectFill"
          :fill="true"
        />
        <image
          v-else-if="content.cover"
          class="block w-full h-320rpx mb-28rpx overflow-hidden rounded-md bg-line"
          :src="content.cover"
          mode="aspectFill"
          @tap="previewImage(content.cover)"
        />
        <text class="block text-2xl font-bold leading-heading text-ink">
          {{ content.title }}
        </text>
        <text class="block mt-16rpx text-sm text-muted">
          {{ content.publishedAt }}
        </text>

        <!-- 所属分类 -->
        <view
          v-if="content.categories.length || content.tags.length"
          class="flex flex-wrap items-center gap-16rpx mt-24rpx"
        >
          <text
            v-for="cat in content.categories"
            :key="cat.mid"
            class="px-22rpx py-8rpx text-sm leading-heading2 text-brand bg-cat-tag rounded-pill"
            @tap="goCategory(cat)"
          >
            {{ cat.name }}
          </text>
          <text
            v-for="tag in content.tags"
            :key="`tag-${tag.mid}`"
            class="text-sm leading-heading2 text-muted"
            @tap="goTag(tag)"
          >
            #{{ tag.name }}
          </text>
        </view>
      </view>

      <!-- 正文 -->
      <view
        v-if="hasContent"
      >
        <markdown-nodes
          :blocks="blocks"
          :heading-index="headingIndex"
          @jumped="headingIndex = -1"
        />
      </view>

      <view class="flex flex-wrap items-center justify-center gap-16rpx">
        <view
          class="box-border flex items-center gap-8rpx rounded-pill px-28rpx py-18rpx text-base font-600 border-1rpx border-solid border-transparent trans-border"
          :class="favorite ? 'bg-brand text-white' : 'bg-brand-soft text-brand'"
          :hover-class="favorite ? 'press-border-brand-2' : 'press-border-brand'"
          :hover-stay-time="80"
          @tap="toggleFavoriteState"
        >
          <wd-icon
            class-prefix="ri"
            :name="favorite ? 'bookmark-3-fill' : 'bookmark-3-line'"
            :custom-class="favorite ? 'text-base text-white' : 'text-base text-brand'"
          />
          <text>{{ favorite ? '已收藏' : '收藏' }}</text>
        </view>
        <view
          v-if="content.likesEnabled"
          class="box-border flex items-center gap-8rpx rounded-pill px-28rpx py-18rpx text-base font-600 border-1rpx border-solid border-transparent trans-border"
          :class="likes?.liked ? 'bg-danger text-white' : 'bg-danger-soft text-danger'"
          :hover-class="likes?.liked ? 'press-border-danger-2' : 'press-border-danger'"
          :hover-stay-time="80"
          @tap="like"
        >
          <wd-icon
            class-prefix="ri"
            :name="likes?.liked ? 'heart-fill' : 'heart-line'"
            :custom-class="likes?.liked ? 'text-base text-white' : 'text-base text-danger'"
          />
          <text>{{ likes?.liked ? '已赞' : liking ? '点赞中…' : '点赞' }} {{ likes ? likes.count : '' }}</text>
        </view>
        <view
          class="box-border flex items-center gap-8rpx rounded-pill px-28rpx py-18rpx text-base font-600 border-1rpx border-solid border-border text-ink trans-border"
          hover-class="press-border-brand"
          :hover-stay-time="80"
          @tap="shareOpen = true"
        >
          <wd-icon
            class-prefix="ri"
            name="share-forward-line"
            custom-class="text-base text-ink-2"
          />
          <text>分享</text>
        </view>
      </view>
      <view
        v-if="toc.length"
        class="fixed bottom-96rpx right-24rpx z-20 rounded-pill bg-brand text-white border-1rpx border-solid border-transparent px-24rpx py-20rpx text-sm trans-border"
        hover-class="press-border-brand-2"
        :hover-stay-time="80"
        @tap="tocOpen = true"
      >
        ☰ 目录
      </view>
      <wd-popup
        v-model="tocOpen"
        position="bottom"
        :z-index="100"
        safe-area-inset-bottom
      >
        <view class="p-40rpx bg-bg text-ink">
          <view class="flex justify-between mb-24rpx">
            <text class="text-lg font-bold">文章目录</text>
            <view
              class="text-brand"
              @tap="tocOpen = false"
            >
              关闭
            </view>
          </view>
          <scroll-view
            scroll-y
            class="h-50vh"
          >
            <view
              v-for="entry in toc"
              :key="entry.index"
              class="py-20rpx text-base border-1rpx border-solid border-transparent rounded-sm trans-border"
              :style="{ paddingLeft: (entry.level - 1) * 20 + 'rpx' }"
              hover-class="press-border-brand"
              :hover-stay-time="80"
              @tap="jump(entry.index)"
            >
              {{ entry.title }}
            </view>
          </scroll-view>
        </view>
      </wd-popup>

      <!-- 关联地点 -->
      <view
        v-if="content.travels.length"
      >
        <text class="block mb-24rpx text-lg font-bold text-ink">
          相关地点
        </text>
        <view class="flex flex-wrap gap-16rpx">
          <view
            v-for="travel in content.travels"
            :key="travel.id"
            class="flex items-center gap-8rpx px-20rpx py-12rpx bg-brand-soft border-1rpx border-solid border-transparent rounded-pill trans-border"
            hover-class="press-border-brand"
            :hover-stay-time="80"
            @tap="goTravel"
          >
            <wd-icon
              class-prefix="ri"
              name="map-pin-line"
              custom-class="text-base text-brand"
            />
            <text class="text-sm text-brand">
              {{ travel.name }}
            </text>
            <wd-icon
              class-prefix="ri"
              name="arrow-right-s-line"
              custom-class="text-base text-brand opacity-70"
            />
          </view>
        </view>
      </view>

      <!-- 相关文章 -->
      <view
        v-if="content.related.length"
      >
        <text class="block mb-24rpx text-lg font-bold text-ink">
          相关文章
        </text>
        <view class="flex flex-col gap-24rpx">
          <view
            v-for="item in content.related"
            :key="item.id"
            class="box-border flex items-center gap-20rpx border-1rpx border-solid border-transparent rounded-md trans-border"
            hover-class="press-border-brand"
            :hover-stay-time="80"
            @tap="goRelated(item)"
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
                  {{ relatedFallback(item.title) }}
                </text>
              </view>
              <cover-badges
                :many-covers="item.manyCovers"
                :cover-count="item.coverCount"
                :travel-count="item.travelCount"
              />
            </view>
            <view class="flex flex-1 flex-col gap-12rpx min-w-0">
              <text class="line-clamp-2 overflow-hidden text-md font-600 leading-heading2 text-ink">
                {{ item.title }}
              </text>
              <text class="text-xs text-muted">
                {{ item.publishedAt }}
              </text>
            </view>
          </view>
        </view>
      </view>

      <!-- 评论区；外层 view 承载根容器 space-y 的间距 -->
      <view>
        <comment-section
          ref="commentSectionRef"
          :cid="contentId"
          :enabled="content.commentEnabled"
        />
      </view>

      <content-share
        v-model="shareOpen"
        :content="content"
      />
    </template>
  </view>
</template>
