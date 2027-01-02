<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { fetchMessagesConfig } from '@/api/messages'
import CommentSection from '@/components/comment-section/comment-section.vue'
import type { CommentSectionExpose } from '@/types/comment'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'

const themeClass = useThemeClass()
// 留言板绑定的文章 id：<=0 表示未配置或加载中，评论区不加载。
const contentId = ref(0)
const commentSectionRef = ref<CommentSectionExpose | null>(null)
const error = ref('')
// 小程序评论总开关关闭时，留言页视为不存在（展示 404）
const notFound = ref(false)

onShareAppMessage(() => defaultShareAppMessage('/pages/messages/index'))
onShareTimeline(() => defaultShareTimeline())
onReachBottom(() => commentSectionRef.value?.loadMore())

onLoad(async () => {
  try {
    const config = await fetchMessagesConfig()
    // 小程序评论关闭：留言页整体下线，按 404 处理
    if (!config.commentEnabled) {
      notFound.value = true
      return
    }
    if (config.contentId && config.contentId > 0) {
      contentId.value = config.contentId
    }
    else {
      error.value = '留言板未配置'
    }
  }
  catch (e) {
    console.error(e)
    error.value = e instanceof Error ? e.message : '留言板加载失败'
  }
})
</script>

<template>
  <!-- 主站关闭评论：留言页不存在 -->
  <view
    v-if="notFound"
    class="flex flex-col items-center justify-center min-h-screen bg-bg space-y-20rpx"
    :class="themeClass"
  >
    <text class="text-140rpx font-bold leading-none text-line">
      404
    </text>
    <text class="text-md text-muted">
      页面不存在
    </text>
  </view>

  <view
    v-else
    class="box-border w-full max-w-750px mx-auto min-h-screen bg-bg px-24rpx pt-40rpx pb-64rpx"
    :class="themeClass"
  >
    <view class="flex items-end justify-between mb-35rpx">
      <view class="flex flex-col">
        <text class="text-display font-bold tracking-snug text-ink">
          留言
        </text>
        <view class="w-56rpx h-6rpx mt-12rpx rounded-3rpx bg-brand" />
      </view>
    </view>

    <view class="space-y-20rpx">
      <view
        v-if="error"
        class="text-base text-muted text-center"
      >
        {{ error }}
      </view>

      <!-- 评论区与文章详情页完全一致；配置加载中 cid 为 0 不发请求，配置确认开启后由组件内的骨架接管 -->
      <comment-section
        v-else
        ref="commentSectionRef"
        :cid="contentId"
        enabled
        title=""
      />
    </view>
  </view>
</template>
