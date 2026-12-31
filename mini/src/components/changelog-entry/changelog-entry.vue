<script setup lang="ts">
import { siteConfig } from '@/site.config'
import type { EntryBlock } from '@/types/changelog'

// 递归渲染更新日志变更内容的块级节点（文本 / 列表，列表可嵌套）。
// 子列表通过自引用本组件渲染 item.children，靠 name 解析递归。
//
// 行内片段（spans）已由 utils/markdown.ts 拍平为扁平叶子，一层 v-for 渲染。
// 刻意不用嵌套结构或自定义组件——小程序原生 <text> 不能包含 <block> 或
// 自定义组件，模板 + 扁平 v-for 是 mp-weixin 实测唯一稳妥路径。
defineOptions({ name: 'ChangelogEntry' })

defineProps<{
  /** 待渲染的块级节点数组 */
  blocks: EntryBlock[]
}>()

// 以 / 开头的根相对链接补全为完整站点地址后复制（小程序无法直接打开外链）
function resolveHref(href: string) {
  if (href.startsWith('/') && !href.startsWith('//') && siteConfig.siteUrl) {
    return siteConfig.siteUrl + href
  }
  return href
}

function openLink(href: string) {
  uni.setClipboardData({
    data: resolveHref(href),
    success: () => uni.showToast({ title: '链接已复制', icon: 'none' }),
  })
}
</script>

<template>
  <block
    v-for="(block, bi) in blocks"
    :key="bi"
  >
    <!-- 文本 -->
    <view
      v-if="block.type === 'text'"
      class="entry-text"
    >
      <text
        v-for="(span, si) in block.spans"
        :key="si"
        class="md-inline"
        :class="span.cls"
        @tap="span.href ? openLink(span.href) : undefined"
      >{{ span.text }}</text>
    </view>

    <!-- 列表 -->
    <view
      v-else-if="block.type === 'list'"
      class="entry-list"
    >
      <view
        v-for="(item, ii) in block.items"
        :key="ii"
        class="entry-list__item"
      >
        <text class="entry-list__marker">
          {{ block.ordered ? `${ii + 1}.` : '•' }}
        </text>
        <view class="entry-list__body">
          <view class="entry-list__line">
            <text
              v-for="(span, si) in item.spans"
              :key="si"
              class="md-inline"
              :class="span.cls"
              @tap="span.href ? openLink(span.href) : undefined"
            >{{ span.text }}</text>
          </view>
          <!-- 嵌套子块（子列表 / 文本），递归渲染 -->
          <changelog-entry
            v-if="item.children.length"
            :blocks="item.children"
          />
        </view>
      </view>
    </view>
  </block>
</template>

<style lang="scss" scoped>
/* ===== 行内 Markdown 片段（与 markdown-nodes 的行内类保持同名同义） ===== */
.md-inline {
  font-size: var(--fs-md);
  line-height: 1.6;
  color: var(--ink);
  word-break: break-word;
}

.md-inline--strong {
  font-weight: 700;
}

.md-inline--em {
  font-style: italic;
}

.md-inline--strike {
  text-decoration: line-through;
}

.md-inline--code {
  padding: 2rpx 10rpx;
  margin: 0 4rpx;
  font-family: var(--code-font-family);
  font-size: var(--fs-sm);
  color: var(--brand-2);
  background: var(--line);
  border-radius: var(--r-sm);
}

.md-inline--link {
  color: var(--brand);
  text-decoration: underline;
}

/* 删除线内嵌链接：两个类命中同一 text，text-decoration 单值属性会被
   后定义的 .md-inline--link 覆盖，需显式写叠加值（CSS3 多值简写） */
.md-inline--strike.md-inline--link {
  text-decoration: line-through underline;
}

/* ===== 文本块 ===== */
.entry-text:not(:last-child) {
  margin-bottom: 10rpx;
}

/* ===== 列表 ===== */
.entry-list__item {
  display: flex;
  align-items: flex-start;
}

.entry-list__item:not(:last-child) {
  margin-bottom: 8rpx;
}

.entry-list__marker {
  flex-shrink: 0;
  min-width: 28rpx;
  margin-right: 28rpx;
  font-size: var(--fs-md);
  line-height: 1.6;
  color: var(--brand);
}

.entry-list__body {
  flex: 1;
  min-width: 0;
}

/* 子列表相对父项缩进 */
.entry-list__body .entry-list {
  margin-top: 8rpx;
}
</style>