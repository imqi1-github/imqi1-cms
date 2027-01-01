<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { fetchContentDetail } from '@/api/content'
import CommentSection from '@/components/comment-section/comment-section.vue'
import MarkdownNodes from '@/components/markdown-nodes/markdown-nodes.vue'
import Skeleton from '@/components/skeleton/skeleton.vue'
import LivePhoto from '@/components/live-photo/live-photo.vue'
import type { ContentDetail, ContentCategory, ContentCover, RelatedContent } from '@/types/content'
import type { MarkdownBlock } from '@/types/markdown'
import { parseMarkdown } from '@/utils/markdown'
import { isLivePhoto } from '@/utils/live-photo'

const content = ref<ContentDetail | null>(null)
const loading = ref(true)
const error = ref('')
// 是否图片版式：从图片分类进入时 URL 带 photo=1，大图在上、信息在下
const isPhoto = ref(false)
// 满屏封面高度：用系统可用高度而非 100vh，避免把导航栏也算进去导致底部标题被截掉
const heroHeight = ref('100vh')
try {
  const { windowHeight } = uni.getWindowInfo()
  if (windowHeight) heroHeight.value = `${windowHeight}px`
}
catch {}

const contentId = ref(0)

const blocks = computed<MarkdownBlock[]>(() =>
  content.value ? parseMarkdown(content.value.content) : [],
)

// 正文是否有内容：为空时头部不显示分隔用的下边框
const hasContent = computed(() => blocks.value.length > 0)

async function load(id: number) {
  loading.value = true
  error.value = ''
  try {
    content.value = await fetchContentDetail(id)
    if (content.value.title) {
      uni.setNavigationBarTitle({ title: content.value.title })
    }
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
  contentId.value = id
  load(id)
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
  uni.previewImage({ urls, current: urls[index] })
}

function previewImage(src: string) {
  uni.previewImage({ urls: [src], current: src })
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
    class="box-border w-full max-w-750px mx-auto min-h-screen bg-bg space-y-35rpx"
    :class="isPhoto && content ? 'px-40rpx pb-40rpx' : 'p-40rpx'"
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
          class="flex flex-col bg-card"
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
            >
              #{{ tag.name }}
            </text>
          </view>
        </view>
      </template>

      <!-- 普通版式头部：封面在标题上方，多图用轮播（尺寸同单封面） -->
      <view
        v-else
        class="bg-card"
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
          >
            #{{ tag.name }}
          </text>
        </view>
      </view>

      <!-- 正文 -->
      <view
        v-if="hasContent"
        class="bg-card"
      >
        <markdown-nodes :blocks="blocks" />
      </view>

      <!-- 关联地点 -->
      <view
        v-if="content.travels.length"
        class="bg-card"
      >
        <text class="block mb-24rpx text-lg font-bold text-ink">
          相关地点
        </text>
        <view class="flex flex-wrap gap-16rpx">
          <view
            v-for="travel in content.travels"
            :key="travel.id"
            class="flex items-center gap-8rpx px-20rpx py-12rpx bg-brand-soft rounded-pill trans-scale-opacity"
            hover-class="press-scale"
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
        class="bg-card"
      >
        <text class="block mb-24rpx text-lg font-bold text-ink">
          相关文章
        </text>
        <view class="flex flex-col gap-24rpx">
          <view
            v-for="item in content.related"
            :key="item.id"
            class="flex items-center gap-20rpx trans-scale-opacity"
            hover-class="press-scale-99"
            :hover-stay-time="80"
            @tap="goRelated(item)"
          >
            <view class="flex-center flex-shrink-0 w-176rpx h-116rpx overflow-hidden bg-line rounded-md">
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

      <!-- 评论区 -->
      <comment-section
        :cid="contentId"
        :enabled="content.commentEnabled"
      />
    </template>
  </view>
</template>
