<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { fetchCategories } from '@/api/category'
import { fetchMessagesConfig } from '@/api/messages'
import Skeleton from '@/components/skeleton/skeleton.vue'
import type { CategoryItem } from '@/types/category'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'

const themeClass = useThemeClass()
const categories = ref<CategoryItem[]>([])
const loading = ref(true)
const categoryCount = computed(() => categories.value.length)
// 评论总开关（跟随主站后台的「开启评论」）：关闭时隐藏「留言」入口。
// 初始 false，避免进页面先显示留言入口、请求返回关闭后再移除造成闪烁；
// 确认允许后才展示，拉取失败保持 false（宁可不显示，也不闪现）。
const commentEnabled = ref(false)

onShareAppMessage(() => defaultShareAppMessage('/pages/category/index'))
onShareTimeline(() => defaultShareTimeline())

onLoad(async () => {
  try {
    categories.value = await fetchCategories()
  }
  catch (error) {
    console.error(error)
    uni.showToast({ title: '分类加载失败', icon: 'none' })
  }
  finally {
    loading.value = false
  }

  // 单独拉评论开关，失败不影响分类展示
  try {
    const config = await fetchMessagesConfig()
    commentEnabled.value = config.commentEnabled
  }
  catch (error) {
    console.error(error)
  }
})

// 无 slug 的分类无法进入详情页，仅提示
function goCategory(item: CategoryItem) {
  if (!item.slug) {
    uni.showToast({ title: '该分类暂不可访问', icon: 'none' })
    return
  }

  uni.navigateTo({
    url: `/pages/category/detail?slug=${encodeURIComponent(item.slug)}&name=${encodeURIComponent(item.name)}`,
  })
}

// 无封面时的兜底文字：取最新一篇文章标题首字，无文章则退回分类名首字
function markOf(item: CategoryItem) {
  const source = item.latestTitle.trim() || item.name.trim()
  return source.charAt(0) || '#'
}

// 分类之外的独立页面入口
const extraPages = [
  { key: 'travel', title: '足迹', icon: 'map-pin-line', url: '/pages/travel/index' },
  { key: 'link', title: '链接', icon: 'links-line', url: '/pages/link/index' },
  { key: 'messages', title: '留言', icon: 'chat-3-line', url: '/pages/messages/index' },
  { key: 'changelog', title: '更新日志', icon: 'file-text-line', url: '/pages/changelog/index' },
  { key: 'reading', title: '收藏与历史', icon: 'bookmark-3-line', url: '/pages/reading/index' },
]

// 主站关闭评论时移除「留言」入口
const visiblePages = computed(() =>
  commentEnabled.value ? extraPages : extraPages.filter(p => p.key !== 'messages'),
)

function goPage(url: string) {
  uni.navigateTo({ url })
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
          分类
        </text>
        <view class="w-56rpx h-6rpx mt-12rpx rounded-3rpx bg-brand" />
      </view>
      <text
        v-if="!loading"
        class="mb-10rpx text-sm text-muted"
      >
        共 {{ categoryCount }} 个分类
      </text>
    </view>

    <view class="space-y-32rpx">
      <!-- 加载中占位：避免分类返回前下方内容跳动 -->
      <view
        v-if="loading"
        class="space-y-32rpx"
      >
        <view>
          <skeleton
            type="list"
            :rows="4"
          />
        </view>
        <view>
          <text class="text-md font-bold text-ink">
            页面
          </text>
        </view>
        <view class="flex flex-wrap gap-20rpx">
          <skeleton
            type="chips"
            :rows="4"
          />
        </view>
      </view>

      <template v-else>
        <!-- 分类列表 -->
        <view>
          <view
            v-for="item in categories"
            :key="item.mid"
            class="flex items-center mb-24rpx p-28rpx border-1rpx border-solid border-border rounded-lg text-muted trans-border"
            hover-class="press-border-brand"
            :hover-stay-time="80"
            @tap="goCategory(item)"
          >
            <view class="relative flex-center w-176rpx h-116rpx mr-24rpx overflow-hidden rounded-md bg-brand-soft flex-shrink-0">
              <wd-img
                v-if="item.cover"
                :src="item.cover"
                width="176rpx"
                height="116rpx"
                mode="aspectFill"
                custom-class="block w-176rpx h-116rpx"
              />
              <text
                v-else
                class="text-44rpx font-bold tracking-wide text-brand"
              >
                {{ markOf(item) }}
              </text>
            </view>
            <view class="flex-1 min-w-0">
              <view class="flex items-center justify-between">
                <text class="overflow-hidden text-lg font-bold text-ink truncate">
                  {{ item.name }}
                </text>
                <text class="ml-16rpx flex-shrink-0 text-xs text-brand">
                  {{ item.contentCount }} 篇
                </text>
              </view>
              <text
                v-if="item.desc"
                class="block overflow-hidden mt-12rpx text-sm leading-normal text-muted truncate"
              >
                {{ item.desc }}
              </text>
            </view>
          </view>
        </view>

        <!-- 页面入口（分类之外的独立页面，如足迹）：小型卡片 -->
        <view>
          <text class="text-md font-bold text-ink">
            页面
          </text>
        </view>
        <view class="flex flex-wrap gap-20rpx">
          <view
            v-for="page in visiblePages"
            :key="page.key"
            class="flex items-center gap-12rpx px-28rpx py-20rpx border-1rpx border-solid border-border rounded-pill trans-border"
            hover-class="press-border-brand"
            :hover-stay-time="80"
            @tap="goPage(page.url)"
          >
            <wd-icon
              class-prefix="ri"
              :name="page.icon"
              custom-class="text-lg text-brand"
            />
            <text class="text-md font-bold text-ink">
              {{ page.title }}
            </text>
          </view>
        </view>
      </template>
    </view>
  </view>
</template>
