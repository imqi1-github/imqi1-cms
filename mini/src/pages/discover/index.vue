<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { fetchDiscover, fetchTags } from '@/api/content'
import CoverBadges from '@/components/cover-badges/cover-badges.vue'
import Skeleton from '@/components/skeleton/skeleton.vue'
import type { DiscoveryItem, PopularTag } from '@/types/content'
import { openArticle } from '@/utils/discover'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'

const themeClass = useThemeClass()
const tags = ref<PopularTag[]>([])
const tagsFailed = ref(false)
const history = ref<string[]>([])
const storageKey = 'article-search-history'
const input = ref('')
const keyword = ref('')
const tagId = ref(0)
const tagName = ref('')
const currentTag = computed(() => tags.value.find(tag => tag.mid === tagId.value)?.name || tagName.value)
const tagTotal = computed(() => tags.value.find(tag => tag.mid === tagId.value)?.count)
const active = computed(() => Boolean(keyword.value || tagId.value))
const items = ref<DiscoveryItem[]>([])
const loading = ref(false)
const failed = ref(false)
const more = ref(false)
const finished = computed(() => !more.value)
const page = ref(0)
let sequence = 0

async function loadTags() {
  tagsFailed.value = false
  try {
    tags.value = await fetchTags()
  }
  catch {
    tagsFailed.value = true
  }
}

function saveHistory(values: string[]) {
  history.value = values
  try {
    uni.setStorageSync(storageKey, values)
  }
  catch {}
}

async function nextPage() {
  if (!active.value || loading.value || !more.value) return
  const current = sequence
  loading.value = true
  failed.value = false
  try {
    const result = await fetchDiscover(keyword.value, tagId.value, page.value + 1)
    if (current !== sequence) return
    items.value.push(...result.items)
    more.value = result.more
    page.value++
  }
  catch {
    if (current === sequence) failed.value = true
  }
  finally {
    if (current === sequence) loading.value = false
  }
}

function search(value = '', mid = 0, name = '') {
  sequence++
  input.value = keyword.value = value.trim()
  tagId.value = mid
  tagName.value = name
  if (keyword.value) saveHistory([keyword.value, ...history.value.filter(entry => entry !== keyword.value)].slice(0, 8))
  items.value = []
  page.value = 0
  loading.value = failed.value = false
  more.value = true
  nextPage()
}

function goTag(tag: PopularTag) {
  uni.navigateTo({ url: `/pages/discover/index?tag=${tag.mid}&name=${encodeURIComponent(tag.name)}` })
}

function highlight(value: string) {
  if (!keyword.value) return [value]
  return value.split(keyword.value).flatMap((part, index) => index ? [keyword.value, part] : [part])
}

function coverFallback(title: string) {
  return title.trim().charAt(0) || '?'
}

onLoad((params) => {
  try {
    const saved = uni.getStorageSync(storageKey)
    if (Array.isArray(saved)) history.value = saved.filter(entry => typeof entry === 'string')
  }
  catch {}
  loadTags()
  const tag = Number(params?.tag)
  if (Number.isInteger(tag) && tag > 0) {
    let name = '标签文章'
    try {
      if (params?.name) name = decodeURIComponent(params.name)
    }
    catch {}
    uni.setNavigationBarTitle({ title: name })
    search('', tag, name)
  }
})
onReachBottom(nextPage)
onShareAppMessage(() => {
  if (tagId.value) {
    return defaultShareAppMessage(`/pages/discover/index?tag=${tagId.value}&name=${encodeURIComponent(tagName.value || currentTag.value)}`)
  }
  return defaultShareAppMessage('/pages/discover/index')
})
onShareTimeline(() => defaultShareTimeline(
  tagId.value ? `tag=${tagId.value}&name=${encodeURIComponent(tagName.value || currentTag.value)}` : '',
))
</script>

<template>
  <view
    class="box-border w-full max-w-750px mx-auto min-h-screen bg-bg px-24rpx text-ink"
    :class="[tagId ? 'pt-40rpx pb-64rpx' : 'pt-48rpx pb-64rpx', themeClass]"
  >
    <template v-if="tagId">
      <view class="flex items-end justify-between mb-35rpx">
        <view class="flex flex-col">
          <text class="text-display font-bold tracking-snug text-ink">
            {{ currentTag }}
          </text>
          <view class="w-56rpx h-6rpx mt-12rpx rounded-3rpx bg-brand" />
        </view>
        <text
          v-if="tagTotal !== undefined"
          class="mb-10rpx text-sm text-muted"
        >
          共 {{ tagTotal }} 篇文章
        </text>
      </view>

      <view class="space-y-40rpx">
        <view v-if="loading && page === 0">
          <skeleton
            type="article-list"
            :rows="6"
          />
        </view>

        <view
          v-else-if="items.length"
          class="overflow-hidden border-1rpx border-solid border-border rounded-lg"
        >
          <view
            v-for="(item, i) in items"
            :key="item.id"
            class="flex items-center p-28rpx trans-bg text-muted"
            :class="i < items.length - 1 ? 'hairline-b' : ''"
            hover-class="press-bg-line"
            :hover-stay-time="80"
            @tap="openArticle(item)"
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

        <view v-if="loading && page > 0">
          <skeleton
            type="article-list"
            :rows="2"
          />
        </view>
        <view
          v-else-if="finished && items.length > 0"
          class="flex items-center justify-center gap-12rpx !mt-56rpx"
        >
          <view class="w-32rpx h-2rpx bg-muted opacity-50" />
          <view class="w-32rpx h-2rpx bg-muted opacity-50" />
        </view>
        <view
          v-else-if="finished"
          class="text-sm text-muted text-center"
        >
          该标签暂无文章
        </view>
        <view
          v-if="failed && !loading"
          class="text-center text-sm text-muted"
          @tap="nextPage"
        >
          加载失败，点击重试
        </view>
      </view>
    </template>

    <template v-else>
      <view class="flex items-center gap-12rpx h-80rpx pl-32rpx pr-12rpx border-1rpx border-solid border-border rounded-pill">
        <input
          v-model="input"
          class="flex-1 min-w-0 h-80rpx text-base text-ink"
          placeholder="搜索标题、摘要或正文"
          placeholder-class="input-ph"
          confirm-type="search"
          :maxlength="80"
          @confirm="search(input)"
        >
        <view
          class="box-border flex-center flex-shrink-0 w-64rpx h-64rpx border-1rpx border-solid border-transparent rounded-full trans-border"
          hover-class="press-border-brand"
          :hover-stay-time="80"
          @tap="search(input)"
        >
          <wd-icon
            class-prefix="ri"
            name="search-line"
            custom-class="text-lg text-muted"
          />
        </view>
      </view>
      <template v-if="!active">
        <view
          v-if="history.length"
          class="mt-40rpx"
        >
          <view class="flex justify-between items-center">
            <text class="text-lg font-bold">最近搜索</text>
            <view
              class="px-12rpx py-4rpx text-muted text-sm border-1rpx border-solid border-transparent rounded-sm trans-border"
              hover-class="press-border-brand"
              :hover-stay-time="80"
              @tap="saveHistory([])"
            >
              清空
            </view>
          </view>
          <view class="flex flex-wrap gap-16rpx mt-24rpx">
            <view
              v-for="entry in history"
              :key="entry"
              class="text-sm text-ink-2 border-1rpx border-solid border-border rounded-pill px-24rpx py-16rpx max-w-full truncate trans-border"
              hover-class="press-border-brand"
              :hover-stay-time="80"
              @tap="search(entry)"
            >
              {{ entry }}
            </view>
          </view>
        </view>
        <view class="mt-48rpx text-lg font-bold">
          文章标签
        </view>
        <view class="flex flex-wrap gap-16rpx mt-24rpx">
          <view
            v-for="tag in tags"
            :key="tag.mid"
            class="flex items-center gap-10rpx text-sm bg-brand-soft text-brand border-1rpx border-solid border-transparent rounded-pill pl-24rpx pr-12rpx py-12rpx trans-border"
            hover-class="press-border-brand"
            :hover-stay-time="80"
            @tap="goTag(tag)"
          >
            <text>#{{ tag.name }}</text>
            <view class="px-12rpx py-4rpx rounded-pill bg-brand text-white">
              <text class="text-xs leading-none">{{ tag.count }}</text>
            </view>
          </view>
          <view
            v-if="tagsFailed"
            class="px-12rpx py-4rpx text-muted border-1rpx border-solid border-transparent rounded-sm trans-border"
            hover-class="press-border-brand"
            :hover-stay-time="80"
            @tap="loadTags"
          >
            标签加载失败，点击重试
          </view>
        </view>
      </template>
      <template v-else>
        <view class="mt-40rpx flex items-center justify-between gap-20rpx">
          <text class="flex-1 min-w-0 truncate text-lg font-bold">
            {{ tagId ? '#' + currentTag : '“' + keyword + '” 的搜索结果' }}
          </text>
          <view
            class="flex-shrink-0 px-12rpx py-4rpx text-sm text-brand border-1rpx border-solid border-transparent rounded-sm trans-border"
            hover-class="press-border-brand"
            :hover-stay-time="80"
            @tap="search()"
          >
            返回全部标签
          </view>
        </view>
        <view
          v-for="item in items"
          :key="item.id"
          class="mt-24rpx box-border flex items-center gap-20rpx p-20rpx border-1rpx border-solid border-border rounded-lg trans-border"
          hover-class="press-border-brand"
          :hover-stay-time="80"
          @tap="openArticle(item)"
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
                {{ coverFallback(item.title) }}
              </text>
            </view>
            <cover-badges
              :many-covers="item.manyCovers"
              :cover-count="item.coverCount"
              :travel-count="item.travelCount"
            />
          </view>
          <view class="flex flex-1 flex-col min-w-0">
            <view class="line-clamp-2 overflow-hidden text-md font-600 leading-heading2 text-ink">
              <text
                v-for="(part, i) in highlight(item.title)"
                :key="i"
                :class="i % 2 ? 'text-brand' : ''"
              >{{ part }}</text>
            </view>
            <view
              v-if="item.snippet"
              class="line-clamp-2 mt-10rpx overflow-hidden text-sm text-ink-2 leading-relaxed"
            >
              <text
                v-for="(part, i) in highlight(item.snippet)"
                :key="i"
                :class="i % 2 ? 'text-brand' : ''"
              >{{ part }}</text>
            </view>
            <text class="block mt-12rpx text-xs text-muted">{{ item.publishedAt }}</text>
          </view>
        </view>
        <view
          v-if="loading || failed || more || !items.length"
          class="py-32rpx text-center text-muted text-sm"
          @tap="nextPage"
        >
          {{ loading ? '加载中…' : failed ? '加载失败，点击重试' : more ? '加载更多' : '没有找到相关文章' }}
        </view>
        <view
          v-else
          class="flex items-center justify-center gap-12rpx !mt-56rpx"
        >
          <view class="w-32rpx h-2rpx bg-muted opacity-50" />
          <view class="w-32rpx h-2rpx bg-muted opacity-50" />
        </view>
      </template>
    </template>
  </view>
</template>
