<script setup lang="ts">
import { computed, inject } from 'vue'
import { commentFormKey } from '@/components/comment-node/context'
import CommentForm from '@/components/comment-form/comment-form.vue'
import type { CommentNode } from '@/types/comment'
import { parseCommentContent } from '@/utils/emoji'

// 递归评论节点：自身在模板里再引用 <comment-node> 渲染 children。
// 自引用靠下方 defineOptions 的 name（CommentNode → kebab: comment-node）解析，
// 是 Vue 内建的递归组件机制，不依赖 easycom autoscan（父页面则需显式 import 本组件）。
defineOptions({ name: 'CommentNode' })

const props = withDefaults(defineProps<{
  /** 当前评论节点 */
  comment: CommentNode
  /** 当前层级：顶层=0，每层递归 +1，用于限制缩进 */
  depth?: number
}>(), {
  depth: 0,
})

// 表单共享上下文（页面 provide）：点「回复」把表单移动到本节点上方。
const ctx = inject(commentFormKey)!

// 表单是否应挂在本节点上方：当前回复目标正是本条评论。
const showFormHere = computed(() => ctx.replyTo.value?.id === props.comment.id)

// 评论正文解析为 text/emoji token：小程序无 v-html，<text> 又不能嵌 <image>，
// 故拆成有序段，由模板用 <text>/<image> 分段渲染（命中表情显示图片，未命中原样保留）。
const contentTokens = computed(() => parseCommentContent(props.comment.content))
</script>

<template>
  <view :class="showFormHere ? 'space-y-20rpx' : ''">
    <view class="flex gap-20rpx py-20rpx">
      <image
        v-if="comment.avatar"
        class="flex-shrink-0 w-64rpx h-64rpx rounded-full bg-line"
        :src="comment.avatar"
        mode="aspectFill"
      />
      <view
        v-else
        class="flex-center flex-shrink-0 w-64rpx h-64rpx rounded-full bg-brand-soft"
      >
        <text class="text-md font-bold text-brand">
          {{ comment.name.charAt(0) || '匿' }}
        </text>
      </view>

      <view class="flex-1 min-w-0">
        <view class="flex items-center flex-wrap gap-12rpx mb-12rpx">
          <text class="text-md font-bold text-ink">
            {{ comment.name }}
          </text>
          <text
            v-if="comment.parentName"
            class="text-xs text-brand"
          >
            回复 @{{ comment.parentName }}
          </text>
          <text class="ml-auto text-xs text-muted">
            {{ comment.publishedAt }}
          </text>
          <text
            class="text-xs text-muted"
            @tap="ctx.startReply(comment)"
          >
            回复
          </text>
        </view>
        <view class="block text-md leading-relaxed text-ink break-words whitespace-pre-wrap">
          <block
            v-for="(token, i) in contentTokens"
            :key="i"
          >
            <text v-if="token.type === 'text'">
              {{ token.value }}
            </text>
            <image
              v-else
              class="inline-block w-48rpx h-48rpx mx-2rpx align-middle"
              :src="token.url"
              mode="aspectFit"
            />
          </block>
        </view>
      </view>
    </view>

    <!-- 回复本条评论时，表单跟随到该评论下方 -->
    <comment-form v-if="showFormHere" />

    <!-- 子评论：递归渲染，层级 +1 -->
    <view
      v-if="comment.children.length"
      :class="depth > 0 ? '' : 'pl-24rpx ml-8rpx'"
    >
      <comment-node
        v-for="child in comment.children"
        :key="child.id"
        :comment="child"
        :depth="depth + 1"
      />
    </view>
  </view>
</template>
