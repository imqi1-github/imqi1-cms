<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { fetchMessagesConfig } from '@/api/messages'
import CommentSection from '@/components/comment-section/comment-section.vue'

// 留言板绑定的文章 id：<=0 表示未配置或加载中，评论区不加载。
const contentId = ref(0)
const error = ref('')
// 小程序评论总开关关闭时，留言页视为不存在（展示 404）
const notFound = ref(false)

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
    class="box-border w-full max-w-750px mx-auto min-h-screen bg-bg p-40rpx space-y-20rpx"
  >
    <view class="bg-card">
      <text class="block text-2xl font-bold text-ink">
        留言板
      </text>
      <text class="block mt-16rpx mb-24rpx text-base leading-body text-muted">
        有什么想说的，都可以在这里留言
      </text>
    </view>

    <view
      v-if="error"
      class="text-base text-muted text-center"
    >
      {{ error }}
    </view>

    <!-- 评论区与文章详情页完全一致；配置加载中 cid 为 0 不发请求，配置确认开启后由组件内的骨架接管 -->
    <comment-section
      v-else
      :cid="contentId"
      enabled
      title="留言"
    />
  </view>
</template>
