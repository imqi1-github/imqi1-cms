<script setup lang="ts">
import { provide, ref, watch } from 'vue'
import { fetchContentComments, submitComment } from '@/api/comment'
import { commentFormKey } from '@/components/comment-node/context'
import CommentForm from '@/components/comment-form/comment-form.vue'
import CommentNodeItem from '@/components/comment-node/comment-node.vue'
import Skeleton from '@/components/skeleton/skeleton.vue'
import type { CommentNode } from '@/types/comment'
import { loadCommentIdentity, saveCommentIdentity } from '@/utils/comment-identity'

const props = withDefaults(defineProps<{
  /** 评论所属文章 id；<=0 时不加载（等待父级传入有效值） */
  cid: number
  /** 区块标题；为空时不渲染标题行 */
  title?: string
  /** 父级已知的服务端评论开关（文章详情 / 留言配置接口下发）；仅决定列表加载期间是否展示骨架，最终渲染仍以评论接口的 commentEnabled 为准 */
  enabled?: boolean
}>(), {
  title: '评论',
  enabled: false,
})

const comments = ref<CommentNode[]>([])
const commentsLoading = ref(false)
const commentsMore = ref(false)
const commentsPage = ref(0)
const commentTotal = ref(0)
const loadingMore = ref(false)
const loadMoreFailed = ref(false)
// 评论总开关（跟随主站后台的「开启评论」）：false 时整个评论区（含输入框）不渲染。
// 初始 false，避免进页面先渲染输入框、请求返回关闭后再撤掉造成布局偏移/闪现；
// 确认允许评论后才展示。拉取失败保持 false（宁可不显示，也不闪现）。
const commentEnabled = ref(false)

// ===== 评论表单状态 =====
// 昵称/邮箱/链接本地留存：上次通过小程序成功评论后写入，进入时自动带出。
const savedIdentity = loadCommentIdentity()
const form = ref({
  name: savedIdentity.name,
  mail: savedIdentity.mail,
  link: savedIdentity.link,
  content: '',
})
const submitting = ref(false)
// 表单必填项，跟随主站设置（由评论列表接口返回）
const requireMail = ref(true)
const requireLink = ref(false)
// 当前回复目标：null 为发表顶级评论
const replyTo = ref<CommentNode | null>(null)

// 评论独立加载：失败静默留空，不打断页面其余内容。
// 请求序号守卫：cid 变化触发新加载时，丢弃过期响应（防旧 cid 数据覆盖新 cid 的评论树/表单设置）。
let loadSeq = 0
async function loadComments(id: number, page = 1) {
  if (!id || id <= 0) return
  const append = page > 1
  if (append) {
    if (loadingMore.value) return
    loadingMore.value = true
    loadMoreFailed.value = false
  }
  else {
    commentsLoading.value = true
    loadingMore.value = false
    loadMoreFailed.value = false
  }
  const cur = ++loadSeq
  try {
    const result = await fetchContentComments(id, page)
    if (cur !== loadSeq) return
    comments.value = append ? [...comments.value, ...result.data] : result.data
    commentsPage.value = page
    commentsMore.value = result.more
    commentTotal.value = result.total
    requireMail.value = result.requireMail
    requireLink.value = result.requireLink
    commentEnabled.value = result.commentEnabled
  }
  catch (e) {
    if (cur !== loadSeq) return
    console.error(e)
    if (append) {
      loadMoreFailed.value = true
    }
    else {
      comments.value = []
      commentsPage.value = 0
      commentsMore.value = false
      commentTotal.value = 0
    }
  }
  finally {
    if (cur !== loadSeq) return
    if (append) loadingMore.value = false
    else commentsLoading.value = false
  }
}

function loadMore() {
  if (!commentEnabled.value || commentsLoading.value || loadingMore.value || !commentsMore.value) return
  loadComments(props.cid, commentsPage.value + 1)
}

defineExpose({ loadMore })

// cid 就绪或变化时加载（immediate 覆盖父级同步传入的场景）
watch(() => props.cid, id => loadComments(id), { immediate: true })

// 点「回复」：记录目标评论，表单跟随移动到该评论上方。
function onReply(comment: CommentNode) {
  replyTo.value = comment
}

function cancelReply() {
  replyTo.value = null
}

async function onSubmit() {
  const name = form.value.name.trim()
  const content = form.value.content.trim()
  const mail = form.value.mail.trim()
  const link = form.value.link.trim()

  if (!name) {
    uni.showToast({ title: '请填写昵称', icon: 'none' })
    return
  }
  if (requireMail.value && !mail) {
    uni.showToast({ title: '请填写邮箱', icon: 'none' })
    return
  }
  if (requireLink.value && !link) {
    uni.showToast({ title: '请填写链接', icon: 'none' })
    return
  }
  if (!content) {
    uni.showToast({ title: '请填写评论内容', icon: 'none' })
    return
  }
  if (submitting.value) return

  submitting.value = true
  try {
    const result = await submitComment({
      cid: props.cid,
      name,
      content,
      mail: mail || undefined,
      link: link || undefined,
      parent_id: replyTo.value?.id,
    })

    // 昵称/邮箱/链接留存，下次自动带出
    saveCommentIdentity({ name, mail, link })

    // 清空正文并退出回复态（表单回到评论区顶端）
    form.value.content = ''
    replyTo.value = null

    if (result.needModeration) {
      uni.showToast({ title: '已提交，待审核后展示', icon: 'none' })
    }
    else {
      uni.showToast({ title: '评论成功', icon: 'success' })
      // 已发布评论立即刷新列表
      loadComments(props.cid)
    }
  }
  catch (e) {
    console.error(e)
    uni.showToast({
      title: e instanceof Error ? e.message : '评论失败',
      icon: 'none',
    })
  }
  finally {
    submitting.value = false
  }
}

// 把表单状态与操作 provide 给 comment-form / comment-node，
// 使表单能在评论区顶端与被回复评论上方之间移动而不丢失输入。
provide(commentFormKey, {
  form,
  submitting,
  requireMail,
  requireLink,
  replyTo,
  startReply: onReply,
  cancelReply,
  submit: onSubmit,
})
</script>

<template>
  <view
    v-if="commentEnabled"
    class="space-y-16rpx"
  >
    <view
      v-if="title"
      class="flex items-baseline gap-8rpx"
    >
      <text class="text-xl font-bold leading-heading text-ink">
        {{ title }}
      </text>
      <text
        v-if="commentTotal"
        class="text-sm text-muted"
      >
        {{ commentTotal }}
      </text>
    </view>

    <!-- 默认：表单固定在评论区顶端；回复时移动到目标评论上方；包一层 view 让 space-y 的 view+view 选择器命中（自定义组件标签在小程序端不参与该选择器） -->
    <view v-if="!replyTo">
      <comment-form />
    </view>

    <view v-if="commentsLoading">
      <skeleton
        type="comment-list"
        :rows="6"
      />
    </view>
    <view
      v-else-if="!comments.length"
      class="text-base text-muted text-center"
    >
      还没有评论，来说两句吧
    </view>
    <view v-else>
      <view>
        <comment-node-item
          v-for="item in comments"
          :key="item.id"
          :comment="item"
        />
      </view>
      <view
        v-if="loadingMore"
        class="py-20rpx text-center text-sm text-muted"
      >
        加载中…
      </view>
      <view
        v-else-if="loadMoreFailed"
        class="py-20rpx text-center text-sm text-muted"
        hover-class="press-dim-60"
        :hover-stay-time="80"
        @tap="loadMore"
      >
        加载失败，点击重试
      </view>
      <view
        v-else-if="commentsMore"
        class="py-20rpx text-center text-sm text-muted"
        hover-class="press-dim-60"
        :hover-stay-time="80"
        @tap="loadMore"
      >
        上滑加载更多
      </view>
      <view
        v-else
        class="flex items-center justify-center gap-12rpx !mt-56rpx"
      >
        <view class="w-32rpx h-2rpx bg-muted opacity-50" />
        <view class="w-32rpx h-2rpx bg-muted opacity-50" />
      </view>
    </view>
  </view>

  <!-- 列表加载中：仅在服务端已确认开启评论时展示标题 + 表单 + 列表骨架 -->
  <view
    v-else-if="commentsLoading && enabled"
  >
    <skeleton
      type="comments"
      :rows="6"
    />
  </view>
</template>
