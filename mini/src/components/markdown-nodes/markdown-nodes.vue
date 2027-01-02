<script setup lang="ts">
import { getCurrentInstance, ref, watch } from 'vue'
import { siteConfig } from '@/site.config'
import WaterfallGrid from '@/components/waterfall-grid/waterfall-grid.vue'
import MusicPlayer from '@/components/music-player/music-player.vue'
import RepoCard from '@/components/repo-card/repo-card.vue'
import LivePhoto from '@/components/live-photo/live-photo.vue'
import type { CalloutType, MarkdownBlock } from '@/types/markdown'
import { previewImageWithSave } from '@/utils/image'
import { isLivePhoto } from '@/utils/live-photo'
import { ensureCodeFont } from '@/utils/code-font'

// 递归渲染 Markdown 块级节点。折叠面板（details）的内容再引用 <markdown-nodes>
// 渲染 children，自引用靠下方 defineOptions 的 name 解析（Vue 内建递归组件机制，
// 父页面需显式 import 本组件）。小程序无法用 v-html，故全部用原生 view/text 渲染。
//
// 行内片段（block.spans）已由 utils/markdown.ts 拍平为扁平叶子（cls/href 就位），
// 模板一层 v-for 渲染即可。刻意不用嵌套结构或自定义组件——小程序原生 <text>
// 不能包含 <block> 或自定义组件，此前两条路线（独立组件 / render function）
// 在 mp-weixin 运行时都翻过车，模板 + 扁平 v-for 是唯一稳妥路径。
defineOptions({ name: 'MarkdownNodes' })

const props = defineProps<{
  /** 待渲染的块级节点数组 */
  blocks: MarkdownBlock[]
  headingIndex?: number
}>()

const emit = defineEmits<{ jumped: [] }>()
const instance = getCurrentInstance()
watch(() => props.headingIndex, (index) => {
  if (index === undefined || index < 0 || !instance?.proxy) return
  const query = uni.createSelectorQuery().in(instance.proxy)
  query.select('#heading-' + index).boundingClientRect()
  query.selectViewport().scrollOffset(() => {})
  query.exec(([rect, viewport]) => {
    if (rect && viewport) uni.pageScrollTo({ scrollTop: Math.max(0, rect.top + viewport.scrollTop - 16), duration: 250 })
    emit('jumped')
  })
})

// 含代码块时按需加载 Nerd Font 图标字体（否则终端图标显示为豆腐块）。
// ensureCodeFont 幂等，嵌套容器里的代码块在各自层级触发也只会加载一次。
watch(
  () => props.blocks,
  (blocks) => {
    if (blocks.some(b => b.type === 'code')) {
      ensureCodeFont()
    }
  },
  { immediate: true },
)

// 提示框图标（小程序无 svg，用 emoji 表意，配色见 UnoCSS 的 callout-icon--* shortcut）
const CALLOUT_ICON: Record<CalloutType, string> = {
  success: '✓',
  warning: '⚠',
  error: '✕',
  info: 'ℹ',
}

// 标题层级 → 字号与颜色
const HEADING_CLS: Record<number, string> = {
  1: 'text-2xl text-ink',
  2: 'text-38rpx text-ink',
  3: 'text-lg text-ink',
  4: 'text-lg text-ink',
  5: 'text-md text-ink',
  6: 'text-md text-muted',
}

// 表格单元格对齐方式
const ALIGN_CLS: Record<string, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
}

// 每个折叠面板的展开状态，用下标标记；默认折叠
const openMap = ref<Record<number, boolean>>({})

function toggleDetails(index: number) {
  openMap.value = { ...openMap.value, [index]: !openMap.value[index] }
}

// 以 / 开头的根相对链接（如 /contents/1）不含域名，直接复制不可用；
// 用配置的网页版站点地址补全为完整地址。// 双斜杠 // 开头（协议相对）与含协议的绝对地址原样返回。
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

function previewImage(src: string) {
  previewImageWithSave([src], src)
}

// 轮播图预览：传入全部图片与当前点击项
function previewImages(urls: string[], current: string) {
  if (!urls.length) return
  previewImageWithSave(urls, current)
}

// 代码块复制：记录已复制的块下标，1.5 秒后恢复按钮文案
const copiedIndex = ref(-1)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
function copyCode(text: string, index: number) {
  uni.setClipboardData({
    data: text,
    success: () => {
      copiedIndex.value = index
      if (copiedTimer) clearTimeout(copiedTimer)
      copiedTimer = setTimeout(() => {
        if (copiedIndex.value === index) copiedIndex.value = -1
      }, 1500)
      uni.showToast({ title: '代码已复制', icon: 'none' })
    },
  })
}
</script>

<template>
  <block
    v-for="(block, bi) in blocks"
    :key="bi"
  >
    <!-- 标题 -->
    <view
      v-if="block.type === 'heading'"
      :id="'heading-' + bi"
      class="mk-heading mt-36rpx mb-16rpx font-bold leading-heading2"
      :class="HEADING_CLS[block.level]"
    >
      <text
        v-for="(span, si) in block.spans"
        :key="si"
        class="mk-inline"
        :class="span.cls"
        @tap="span.href ? openLink(span.href) : undefined"
      >{{ span.text }}</text>
    </view>

    <!-- 段落 -->
    <view
      v-else-if="block.type === 'paragraph'"
      class="mk-paragraph my-20rpx text-md leading-loose text-ink"
    >
      <text
        v-for="(span, si) in block.spans"
        :key="si"
        class="mk-inline"
        :class="span.cls"
        @tap="span.href ? openLink(span.href) : undefined"
      >{{ span.text }}</text>
    </view>

    <!-- 引用 -->
    <view
      v-else-if="block.type === 'quote'"
      class="mk-quote my-24rpx px-24rpx py-16rpx bg-line quote-bar rounded-r-sm text-md leading-loose text-muted"
    >
      <text
        v-for="(span, si) in block.spans"
        :key="si"
        class="mk-inline"
        :class="span.cls"
        @tap="span.href ? openLink(span.href) : undefined"
      >{{ span.text }}</text>
    </view>

    <!-- 列表 -->
    <view
      v-else-if="block.type === 'list'"
      class="mk-list my-20rpx text-md leading-loose text-ink"
    >
      <view
        v-for="(item, ii) in block.items"
        :key="ii"
        class="mk-list__item flex my-10rpx"
      >
        <text class="mk-list__marker flex-shrink-0 mr-14rpx text-brand">
          {{ block.ordered ? `${ii + 1}.` : '•' }}
        </text>
        <view class="mk-list__body flex-1 min-w-0">
          <text
            v-for="(span, si) in item"
            :key="si"
            class="mk-inline"
            :class="span.cls"
            @tap="span.href ? openLink(span.href) : undefined"
          >{{ span.text }}</text>
        </view>
      </view>
    </view>

    <!-- 代码块 -->
    <view
      v-else-if="block.type === 'code'"
      class="mk-code box-border w-full my-24rpx overflow-hidden border-1rpx border-solid border-code-border rounded-md"
    >
      <scroll-view
        class="mk-code__scroll box-border w-full whitespace-nowrap"
        scroll-x
      >
        <view class="mk-code__body inline-block p-24rpx leading-relaxed">
          <view
            v-for="(codeLine, li) in block.lines"
            :key="li"
            class="mk-code__line min-h-44rpx fs-0 whitespace-pre"
          >
            <!-- token 文本不可换行，否则会引入多余空白破坏代码显示 -->
            <!-- eslint-disable vue/multiline-html-element-content-newline, vue/singleline-html-element-content-newline -->
            <text
              v-for="(token, ti) in codeLine"
              :key="ti"
              class="mk-code__token font-mono text-base"
              :class="`tok--${token.type}`"
              space="nbsp"
            >{{ token.text }}</text>
            <text v-if="codeLine.length === 0">{{ ' ' }}</text>
            <!-- eslint-enable vue/multiline-html-element-content-newline, vue/singleline-html-element-content-newline -->
          </view>
        </view>
      </scroll-view>

      <!-- 语言 / 文件名信息栏与复制按钮（置于底部） -->
      <view
        class="mk-code__bar flex items-center justify-between gap-16rpx px-24rpx py-14rpx bg-code-bar hairline-code-bar"
      >
        <view class="flex items-center gap-16rpx min-w-0">
          <text
            v-if="block.lang"
            class="mk-code__lang flex-shrink-0 font-mono text-xs font-600 tracking-wide text-code-lang uppercase"
          >
            {{ block.lang }}
          </text>
          <text
            v-if="block.fileName"
            class="mk-code__file overflow-hidden font-mono text-xs text-code-file truncate"
          >
            {{ block.fileName }}
          </text>
        </view>
        <view
          class="box-border flex flex-shrink-0 items-center gap-6rpx px-12rpx py-6rpx text-xs border-1rpx border-solid border-transparent rounded-sm trans-border"
          :class="copiedIndex === bi ? 'text-brand' : 'text-code-lang'"
          hover-class="press-border-brand"
          :hover-stay-time="80"
          @tap="copyCode(block.text, bi)"
        >
          <wd-icon
            class-prefix="ri"
            :name="copiedIndex === bi ? 'check-line' : 'file-copy-line'"
            custom-class="text-sm"
          />
          <text>{{ copiedIndex === bi ? '已复制' : '复制' }}</text>
        </view>
      </view>
    </view>

    <!-- 图片：实况照片用 live-photo 组件（点击播放内嵌视频），普通图片用 image -->
    <live-photo
      v-else-if="block.type === 'image' && block.isLive"
      class="mk-image w-full my-24rpx rounded-sm"
      :src="block.src"
      :alt="block.alt"
      mode="widthFix"
      radius="12rpx"
    />
    <image
      v-else-if="block.type === 'image'"
      class="mk-image w-full my-24rpx rounded-sm"
      :src="block.src"
      mode="widthFix"
      @tap="previewImage(block.src)"
    />

    <!-- 分割线 -->
    <view
      v-else-if="block.type === 'divider'"
      class="mk-divider h-1rpx my-40rpx bg-line"
    />

    <!-- 表格 -->
    <scroll-view
      v-else-if="block.type === 'table'"
      class="mk-table-scroll box-border w-full my-24rpx whitespace-nowrap"
      scroll-x
    >
      <view class="mk-table inline-block min-w-full overflow-hidden border-1rpx border-solid border-border rounded-sm">
        <!-- 表头 -->
        <view
          class="mk-table__row mk-table__row--head flex bg-line"
          :class="block.rows.length ? 'hairline-b' : ''"
        >
          <view
            v-for="(cell, ci) in block.header"
            :key="ci"
            class="mk-table__cell mk-table__cell--head box-border min-w-180rpx flex-1 px-22rpx py-16rpx text-base leading-body font-bold text-ink"
            :class="[ALIGN_CLS[block.aligns[ci] || 'left'], ci < block.header.length - 1 ? 'hairline-r' : '']"
          >
            <text
              v-for="(span, si) in cell"
              :key="si"
              class="mk-inline"
              :class="span.cls"
              @tap="span.href ? openLink(span.href) : undefined"
            >{{ span.text }}</text>
          </view>
        </view>

        <!-- 数据行 -->
        <view
          v-for="(row, ri) in block.rows"
          :key="ri"
          class="mk-table__row flex"
          :class="ri < block.rows.length - 1 ? 'hairline-b' : ''"
        >
          <view
            v-for="(cell, ci) in row"
            :key="ci"
            class="mk-table__cell box-border min-w-180rpx flex-1 px-22rpx py-16rpx text-base leading-body text-ink"
            :class="[ALIGN_CLS[block.aligns[ci] || 'left'], ci < row.length - 1 ? 'hairline-r' : '']"
          >
            <text
              v-for="(span, si) in cell"
              :key="si"
              class="mk-inline"
              :class="span.cls"
              @tap="span.href ? openLink(span.href) : undefined"
            >{{ span.text }}</text>
          </view>
        </view>
      </view>
    </scroll-view>

    <!-- 折叠面板 -->
    <view
      v-else-if="block.type === 'details'"
      class="mk-details my-24rpx overflow-hidden border-1rpx border-solid border-border rounded-sm"
    >
      <view
        class="mk-details__summary flex items-center px-24rpx py-20rpx bg-line"
        hover-class="press-dim-85"
        :hover-stay-time="80"
        @tap="toggleDetails(bi)"
      >
        <text
          class="mk-details__arrow mr-14rpx text-xs text-muted trans-transform"
          :class="openMap[bi] ? 'rotate-open' : ''"
        >
          ▶
        </text>
        <text class="mk-details__title text-md font-600 text-ink">
          {{ block.summary }}
        </text>
      </view>
      <view
        v-if="openMap[bi]"
        class="mk-details__content px-24rpx pt-4rpx pb-20rpx"
      >
        <markdown-nodes :blocks="block.children" />
      </view>
    </view>

    <!-- 提示框 -->
    <view
      v-else-if="block.type === 'callout'"
      class="mk-callout flex items-start px-24rpx py-4rpx my-24rpx border-1rpx border-solid rounded-sm"
      :class="`callout--${block.variant}`"
    >
      <text
        class="mk-callout__icon flex-shrink-0 mt-22rpx mr-16rpx text-md font-bold leading-body"
        :class="`callout-icon--${block.variant}`"
      >
        {{ CALLOUT_ICON[block.variant] }}
      </text>
      <view class="mk-callout__body flex-1 min-w-0">
        <markdown-nodes :blocks="block.children" />
      </view>
    </view>

    <!-- 大链接卡片 -->
    <view
      v-else-if="block.type === 'card' && block.variant === 'big'"
      class="mk-card flex my-32rpx overflow-hidden border-1rpx border-solid border-border rounded-md trans-border"
      hover-class="press-border-brand"
      :hover-stay-time="80"
      @tap="openLink(block.url)"
    >
      <image
        v-if="block.image"
        class="mk-card__cover flex-shrink-0 w-200rpx h-200rpx bg-line"
        :src="block.image"
        mode="aspectFill"
        @tap.stop="previewImage(block.image)"
      />
      <view class="mk-card__body flex flex-1 flex-col justify-center min-w-0 px-28rpx py-24rpx">
        <view class="mk-card__head flex items-start justify-between">
          <text class="mk-card__title flex-1 min-w-0 overflow-hidden text-lg font-bold leading-heading2 text-ink">
            {{ block.title }}
          </text>
          <text class="mk-card__ext flex-shrink-0 ml-12rpx text-md text-muted">
            ↗
          </text>
        </view>
        <text
          v-if="block.description"
          class="mk-card__desc mt-12rpx text-base leading-body text-muted"
        >
          {{ block.description }}
        </text>
        <text class="mk-card__url mt-18rpx overflow-hidden text-xs leading-heading2 text-muted truncate">
          {{ block.url }}
        </text>
      </view>
    </view>

    <!-- 小链接卡片 -->
    <view
      v-else-if="block.type === 'card' && block.variant === 'simple'"
      class="mk-simple-card flex items-center px-28rpx py-22rpx my-24rpx border-1rpx border-solid border-border rounded-sm trans-border"
      hover-class="press-border-brand"
      :hover-stay-time="80"
      @tap="openLink(block.url)"
    >
      <text class="mk-simple-card__title flex-shrink-0 max-w-p50 overflow-hidden text-md font-600 text-ink truncate">
        {{ block.title }}
      </text>
      <text class="mk-simple-card__url flex-1 min-w-0 mx-16rpx overflow-hidden text-xs text-muted text-right truncate">
        {{ block.url }}
      </text>
      <text class="mk-simple-card__ext flex-shrink-0 text-base text-muted">
        ↗
      </text>
    </view>

    <!-- 轮播图 -->
    <view
      v-else-if="block.type === 'swiper'"
      class="mk-swiper my-32rpx"
    >
      <swiper
        class="mk-swiper__box w-full h-460rpx overflow-hidden rounded-md bg-line"
        :indicator-dots="block.slides.length > 1"
        indicator-color="rgba(255,255,255,0.4)"
        indicator-active-color="#fff"
        :circular="true"
      >
        <swiper-item
          v-for="(slide, si) in block.slides"
          :key="si"
        >
          <live-photo
            v-if="isLivePhoto(slide.url)"
            class="mk-swiper__img w-full h-full"
            :src="slide.url"
            :alt="slide.title"
            mode="aspectFill"
            :fill="true"
          />
          <image
            v-else
            class="mk-swiper__img w-full h-full"
            :src="slide.url"
            mode="aspectFill"
            @tap="previewImages(block.slides.map(s => s.url), slide.url)"
          />
          <view
            class="mk-swiper__caption absolute right-0 bottom-0 left-0 px-28rpx grad-photo60"
            :class="slide.title ? 'pt-48rpx pb-20rpx' : 'pt-96rpx pb-24rpx'"
          >
            <text
              v-if="slide.title"
              class="mk-swiper__caption-text block overflow-hidden text-sm leading-heading2 text-white truncate"
            >
              {{ slide.title }}
            </text>
          </view>
        </swiper-item>
      </swiper>
    </view>

    <!-- 瀑布流 -->
    <waterfall-grid
      v-else-if="block.type === 'waterfall'"
      :images="block.images"
    />

    <!-- 音乐播放器 -->
    <music-player
      v-else-if="block.type === 'music'"
      :id="block.id"
      :server="block.server"
      :media-type="block.mediaType"
    />

    <!-- 仓库卡片 -->
    <repo-card
      v-else-if="block.type === 'repo'"
      :platform="block.platform"
      :owner="block.owner"
      :repo="block.repo"
      :url="block.url"
    />

    <!-- 视频：原生 <video> 播放，带控制条 -->
    <view
      v-else-if="block.type === 'video'"
      class="mk-video my-32rpx"
    >
      <video
        class="mk-video__player w-full h-422rpx overflow-hidden bg-black rounded-md"
        :src="block.src"
        :controls="true"
        :show-center-play-btn="true"
        :enable-progress-gesture="true"
        object-fit="contain"
        preload="metadata"
      />
    </view>
  </block>
</template>
