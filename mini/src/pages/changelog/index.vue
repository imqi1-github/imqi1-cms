<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { fetchChangelogs } from '@/api/changelog'
import ChangelogEntry from '@/components/changelog-entry/changelog-entry.vue'
import Skeleton from '@/components/skeleton/skeleton.vue'
import { parseEntryBlocks } from '@/utils/changelog-entry'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'
import type { ChangelogGroup, ChangelogType } from '@/types/changelog'

const themeClass = useThemeClass()
const groups = ref<ChangelogGroup[]>([])
const loading = ref(true)
const loadingMore = ref(false)
const failed = ref(false)
const page = ref(0)
const more = ref(true)

// 变更内容支持简易 Markdown：行内（粗体 / 斜体 / 行内码 / 链接）与
// 块级列表（有序 / 无序 / 嵌套），解析成块级节点交给 ChangelogEntry 渲染。
function parseEntry(value: string) {
  return parseEntryBlocks(value)
}

// 变更类别 → 徽标配色 class；未知类别回退到「其他」
const TAG_CLASS: Record<ChangelogType, string> = {
  功能: 'tag--feature',
  优化: 'tag--optimize',
  修复: 'tag--fix',
  删除: 'tag--delete',
  设计: 'tag--design',
  新增: 'tag--add',
  其他: 'tag--other',
}

function tagClassOf(type: string) {
  return TAG_CLASS[type as ChangelogType] ?? 'tag--other'
}

// createTime → 「M月D日」
function formatDay(iso: string) {
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

// 当月变更条目总数：一次发布（一条日志）可含多条变更，右上角计数按条目累加
function entryCount(group: ChangelogGroup) {
  return group.logs.reduce((sum, log) => sum + log.entries.length, 0)
}

// 同月日志可能跨页返回，按年月合并到已有分组
function mergeGroups(incoming: ChangelogGroup[]) {
  for (const group of incoming) {
    const last = groups.value[groups.value.length - 1]
    if (last && last.year === group.year && last.month === group.month) last.logs.push(...group.logs)
    else groups.value.push({ year: group.year, month: group.month, logs: [...group.logs] })
  }
}

async function loadMore() {
  if (loadingMore.value || !more.value) return
  loadingMore.value = true
  failed.value = false
  try {
    const result = await fetchChangelogs(page.value + 1)
    page.value += 1
    more.value = result.more
    mergeGroups(result.groups)
  }
  catch (e) {
    console.error(e)
    failed.value = true
  }
  finally {
    loadingMore.value = false
    loading.value = false
  }
}

onLoad(() => {
  loadMore()
})
onReachBottom(loadMore)

onShareAppMessage(() => defaultShareAppMessage('/pages/changelog/index'))
onShareTimeline(() => defaultShareTimeline())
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
          更新日志
        </text>
        <view class="w-56rpx h-6rpx mt-12rpx rounded-3rpx bg-brand" />
      </view>
      <text class="mb-10rpx text-sm text-muted">
        记录每一次迭代与改进
      </text>
    </view>

    <view class="space-y-48rpx">
      <!-- 状态 -->
      <view v-if="loading && !failed">
        <skeleton
          type="logs"
          :rows="3"
        />
      </view>
      <view
        v-else-if="failed && page === 0"
        class="text-base text-muted text-center"
        hover-class="press-dim-60"
        :hover-stay-time="80"
        @tap="loadMore"
      >
        更新日志加载失败，点击重试
      </view>
      <view
        v-else-if="!groups.length"
        class="text-base text-muted text-center"
      >
        暂无更新日志
      </view>

      <!-- 时间线 -->
      <view v-else>
        <view
          v-for="group in groups"
          :key="`${group.year}-${group.month}`"
          class="mb-36rpx"
        >
          <view class="flex items-center pb-20rpx">
            <text class="flex-1 text-lg font-bold tracking-snug text-ink">
              {{ group.year }}年{{ group.month }}月
            </text>
            <text class="text-xs text-muted">
              {{ entryCount(group) }} 条
            </text>
          </view>

          <view>
            <view
              v-for="(log, i) in group.logs"
              :key="log.id"
              class="py-20rpx"
              :class="i < group.logs.length - 1 ? 'hairline-b' : ''"
            >
              <view class="flex items-center mb-12rpx">
                <text class="text-sm font-bold leading-normal text-brand">
                  {{ formatDay(log.createTime) }}
                </text>
              </view>
              <view
                v-for="(entry, j) in log.entries"
                :key="j"
                :class="j < log.entries.length - 1 ? 'mb-18rpx' : ''"
              >
                <changelog-entry
                  :blocks="parseEntry(entry.value)"
                  :trailing-type="entry.type"
                  :trailing-type-class="tagClassOf(entry.type)"
                />
              </view>
            </view>
          </view>
        </view>

        <view
          v-if="loadingMore || failed || more"
          class="py-32rpx text-center text-sm text-muted"
          hover-class="press-dim-60"
          :hover-stay-time="80"
          @tap="loadMore"
        >
          {{ loadingMore ? '加载中…' : failed ? '加载失败，点击重试' : '上滑加载更多' }}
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
  </view>
</template>
