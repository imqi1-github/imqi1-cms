<script setup lang="ts">
import { computed, inject, onMounted, ref } from 'vue'
import { commentFormKey } from '@/components/comment-node/context'

// 评论输入表单：所有状态来自页面 provide 的共享上下文，
// 因此本组件在「评论区顶端」与「被回复评论上方」之间移动时不会丢失已输入内容。
const ctx = inject(commentFormKey)!
const { form, submitting, requireMail, requireLink, replyTo, cancelReply, submit } = ctx

// 原生 <textarea> 首帧按默认窄几何渲染，占位符会逐字竖排、下一帧才横排。
// 故首帧占位符置空（无竖排可闪），下一帧再填——仍是直连 textarea，无占位 view。
const placeholderReady = ref(false)
onMounted(() => {
  setTimeout(() => { placeholderReady.value = true }, 0)
})

// 原生 <textarea>：直接渲染（不再用「占位 view + 延迟挂载」；稳定态高度由 CSS 固定收敛）
// 占位文案：普通态/回复态跟随 replyTo，与 textarea 的 :placeholder 保持一致。
const placeholderText = computed(() => replyTo.value ? `回复 @${replyTo.value.name}…` : '写下你的评论…')
</script>

<template>
  <view class="space-y-20rpx my-20rpx!">
    <view
      v-if="replyTo"
      class="flex items-center justify-between px-20rpx py-12rpx bg-line rounded-sm"
    >
      <text class="text-sm text-brand">
        回复 @{{ replyTo.name }}
      </text>
      <text
        class="text-sm text-muted"
        @tap="cancelReply"
      >
        取消
      </text>
    </view>

    <view class="flex gap-16rpx">
      <input
        v-model="form.name"
        class="box-border flex-1 min-w-0 h-72rpx px-20rpx text-base text-ink bg-bg border-1rpx border-solid border-border rounded-sm"
        placeholder="昵称（必填）"
        placeholder-class="input-ph"
        :maxlength="50"
      >
      <input
        v-model="form.mail"
        class="box-border flex-1 min-w-0 h-72rpx px-20rpx text-base text-ink bg-bg border-1rpx border-solid border-border rounded-sm"
        :placeholder="requireMail ? '邮箱（必填）' : '邮箱（选填）'"
        placeholder-class="input-ph"
        type="text"
      >
    </view>

    <input
      v-model="form.link"
      class="box-border block w-full h-72rpx px-20rpx text-base text-ink bg-bg border-1rpx border-solid border-border rounded-sm"
      :placeholder="requireLink ? '网址（必填）' : '网址（选填）'"
      placeholder-class="input-ph"
      type="text"
    >

    <!-- 原生 <textarea>：直接渲染（不再用占位 view / 延迟挂载；稳定态高度由 CSS 固定收敛） -->
    <textarea
      v-model="form.content"
      class="box-border w-full h-180rpx p-20rpx text-md leading-body text-ink bg-bg border-1rpx border-solid border-border rounded-sm"
      :placeholder="placeholderReady ? placeholderText : ''"
      placeholder-class="input-ph"
      :maxlength="5000"
    />

    <button
      class="btn-reset py-15rpx text-md font-600 text-white bg-brand rounded-pill"
      :class="submitting ? 'opacity-60' : ''"
      :loading="submitting"
      :disabled="submitting"
      @tap="submit"
    >
      {{ submitting ? '提交中…' : '发表评论' }}
    </button>
  </view>
</template>
