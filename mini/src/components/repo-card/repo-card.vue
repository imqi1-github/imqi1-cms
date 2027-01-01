<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { fetchRepo } from '@/api/repo'
import type { MiniRepo } from '@/types/repo'

// 仓库卡片：主站前端直接 fetch github/gitee API，小程序改走后端 /api/mini/repo 代理。
const props = defineProps<{
  platform: 'github' | 'gitee'
  owner: string
  repo: string
  url: string
}>()

const info = ref<MiniRepo | null>(null)
const loading = ref(true)
const error = ref('')

// 语言 → 圆点颜色（覆盖常见语言，其余灰色）
const LANG_COLOR: Record<string, string> = {
  JavaScript: '#f1e05a',
  TypeScript: '#3178c6',
  Python: '#3572a5',
  Java: '#b07219',
  Go: '#00add8',
  Rust: '#dea584',
  'C++': '#f34b7d',
  Vue: '#41b883',
}

function langColor(lang: string) {
  return LANG_COLOR[lang] || '#94a3b8'
}

// 大数值千分位，便于展示 star/fork
function formatCount(n: number) {
  return n.toLocaleString()
}

function openRepo() {
  uni.setClipboardData({
    data: props.url,
    success: () => uni.showToast({ title: '仓库链接已复制', icon: 'none' }),
  })
}

onMounted(() => {
  fetchRepo(props.platform, props.owner, props.repo)
    .then((data) => {
      info.value = data
    })
    .catch((e: unknown) => {
      error.value = e instanceof Error ? e.message : '仓库信息加载失败'
    })
    .finally(() => {
      loading.value = false
    })
})
</script>

<template>
  <view class="my-32rpx">
    <view
      v-if="loading"
      class="p-40rpx text-base text-muted text-center bg-card border-1rpx border-solid border-border rounded-md"
    >
      仓库信息加载中…
    </view>
    <view
      v-else-if="error"
      class="p-40rpx text-base text-muted text-center bg-card border-1rpx border-solid border-border rounded-md"
    >
      {{ error }}
    </view>

    <view
      v-else-if="info"
      class="overflow-hidden bg-card border-1rpx border-solid border-border rounded-md"
      hover-class="press-border-brand"
      :hover-stay-time="80"
      @tap="openRepo"
    >
      <!-- 顶部：平台 + 公开/私有 -->
      <view class="flex items-center justify-between px-24rpx py-16rpx bg-line">
        <text
          class="text-sm font-600"
          :class="info.platform === 'github' ? 'text-ink' : 'text-gitee'"
        >
          {{ info.platform === 'github' ? 'GitHub' : 'Gitee' }}
        </text>
        <text
          class="px-14rpx py-2rpx text-xs rounded-lg"
          :class="info.isPrivate ? 'text-warning bg-warning-soft' : 'text-success bg-success-soft'"
        >
          {{ info.isPrivate ? '私有' : '公开' }}
        </text>
      </view>

      <!-- 内容 -->
      <view class="p-24rpx">
        <view class="flex items-start justify-between">
          <text class="flex-1 min-w-0 overflow-hidden text-md font-bold text-ink truncate">
            {{ info.fullName }}
          </text>
          <text class="flex-shrink-0 ml-12rpx text-base text-muted">
            ↗
          </text>
        </view>

        <text
          v-if="info.description"
          class="block mt-12rpx overflow-hidden text-base leading-body text-muted"
        >
          {{ info.description }}
        </text>

        <view class="flex items-center mt-20rpx">
          <text class="mr-28rpx text-sm text-muted">
            ★ {{ formatCount(info.stars) }}
          </text>
          <text class="mr-28rpx text-sm text-muted">
            ⑂ {{ formatCount(info.forks) }}
          </text>
          <view
            v-if="info.language"
            class="flex items-center"
          >
            <view
              class="w-16rpx h-16rpx mr-10rpx rounded-full"
              :style="{ background: langColor(info.language) }"
            />
            <text class="text-sm text-muted">
              {{ info.language }}
            </text>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
