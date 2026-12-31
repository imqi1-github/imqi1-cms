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
  <view class="comment">
    <view class="comment__main">
      <image
        v-if="comment.avatar"
        class="comment__avatar"
        :src="comment.avatar"
        mode="aspectFill"
      />
      <view
        v-else
        class="comment__avatar comment__avatar--fallback"
      >
        <text class="comment__avatar-text">
          {{ comment.name.charAt(0) || '匿' }}
        </text>
      </view>

      <view class="comment__body">
        <view class="comment__head">
          <text class="comment__name">
            {{ comment.name }}
          </text>
          <text
            v-if="comment.parentName"
            class="comment__reply"
          >
            回复 @{{ comment.parentName }}
          </text>
          <text class="comment__time">
            {{ comment.publishedAt }}
          </text>
          <text
            class="comment__action"
            @tap="ctx.startReply(comment)"
          >
            回复
          </text>
        </view>
        <view class="comment__content">
          <block
            v-for="(token, i) in contentTokens"
            :key="i"
          >
            <text v-if="token.type === 'text'">
              {{ token.value }}
            </text>
            <image
              v-else
              class="comment__emoji"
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
      class="comment__children"
      :class="{ 'comment__children--flat': depth > 0 }"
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

<style lang="scss" scoped>
.comment {
  &__main {
    display: flex;
    gap: 20rpx;
    padding: 20rpx 0;
  }

  &__avatar {
    flex-shrink: 0;
    width: 64rpx;
    height: 64rpx;
    border-radius: 50%;
    background: var(--line);
  }

  &__avatar--fallback {
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--brand-soft);
  }

  &__avatar-text {
    font-size: var(--fs-md);
    font-weight: 700;
    color: var(--brand);
  }

  &__body {
    flex: 1;
    min-width: 0;
  }

  &__head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12rpx;
    margin-bottom: 12rpx;
  }

  &__name {
    font-size: var(--fs-md);
    font-weight: 700;
    color: var(--ink);
  }

  &__reply {
    font-size: var(--fs-xs);
    color: var(--brand);
  }

  &__time {
    margin-left: auto;
    font-size: var(--fs-xs);
    color: var(--muted);
  }

  &__content {
    display: block;
    font-size: var(--fs-md);
    line-height: 1.7;
    color: var(--ink);
    word-break: break-word;
    white-space: pre-wrap;
  }

  // 行内表情：与文字同高混排，inline-block + vertical-align 贴中线
  &__emoji {
    display: inline-block;
    width: 48rpx;
    height: 48rpx;
    margin: 0 2rpx;
    vertical-align: middle;
  }

  &__action {
    font-size: var(--fs-xs);
    color: var(--muted);

    &:active {
      color: var(--brand);
    }
  }

  // 子评论区：仅第一级回复缩进；二级及更深不再深缩（与一级回复左对齐），避免无限往右缩
  &__children {
    padding-left: 24rpx;
    margin-left: 8rpx;

    &--flat {
      padding-left: 0;
      margin-left: 0;
    }
  }
}
</style>
