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

const props = withDefaults(defineProps<{
  /** 待渲染的块级节点数组 */
  blocks: EntryBlock[]
  /** 是否为列表项内的嵌套渲染（嵌套列表顶部留间距） */
  nested?: boolean
  /** 追加在最后一行行尾的变更类型徽标 */
  trailingType?: string
  /** 上述徽标的配色类 */
  trailingTypeClass?: string
}>(), {
  nested: false,
  trailingType: '',
  trailingTypeClass: '',
})

function isLastBlock(bi: number) {
  return bi === props.blocks.length - 1
}

function isLastItem(block: EntryBlock, bi: number, ii: number) {
  return isLastBlock(bi) && block.type === 'list' && ii === block.items.length - 1
}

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
      class="entry-text text-md leading-body text-ink"
      :class="bi < blocks.length - 1 ? 'mb-10rpx' : ''"
    >
      <text
        v-for="(span, si) in block.spans"
        :key="si"
        class="mk-inline"
        :class="span.cls"
        @tap="span.href ? openLink(span.href) : undefined"
      >{{ span.text }}</text>
      <text
        v-if="isLastBlock(bi) && trailingType"
        class="mk-inline"
      >{{ ' ' }}</text>
      <view
        v-if="isLastBlock(bi) && trailingType"
        class="inline-block align-middle px-14rpx py-4rpx text-xs font-bold leading-normal rounded-sm"
        :class="trailingTypeClass"
      >
        {{ trailingType }}
      </view>
    </view>

    <!-- 列表 -->
    <view
      v-else-if="block.type === 'list'"
      class="entry-list text-md leading-body text-ink"
      :class="nested ? 'mt-8rpx' : ''"
    >
      <view
        v-for="(item, ii) in block.items"
        :key="ii"
        class="entry-list__item flex items-start"
        :class="ii < block.items.length - 1 ? 'mb-8rpx' : ''"
      >
        <text class="entry-list__marker flex-shrink-0 min-w-28rpx mr-28rpx text-brand">
          {{ block.ordered ? `${ii + 1}.` : '•' }}
        </text>
        <view class="entry-list__body flex-1 min-w-0">
          <view class="entry-list__line">
            <text
              v-for="(span, si) in item.spans"
              :key="si"
              class="mk-inline"
              :class="span.cls"
              @tap="span.href ? openLink(span.href) : undefined"
            >{{ span.text }}</text>
            <text
              v-if="isLastItem(block, bi, ii) && !item.children.length && trailingType"
              class="mk-inline"
            >{{ ' ' }}</text>
            <view
              v-if="isLastItem(block, bi, ii) && !item.children.length && trailingType"
              class="inline-block align-middle px-14rpx py-4rpx text-xs font-bold leading-normal rounded-sm"
              :class="trailingTypeClass"
            >
              {{ trailingType }}
            </view>
          </view>
          <!-- 嵌套子块（子列表 / 文本），递归渲染 -->
          <changelog-entry
            v-if="item.children.length"
            :blocks="item.children"
            :nested="true"
            :trailing-type="isLastItem(block, bi, ii) ? trailingType : ''"
            :trailing-type-class="isLastItem(block, bi, ii) ? trailingTypeClass : ''"
          />
        </view>
      </view>
    </view>
  </block>
</template>
