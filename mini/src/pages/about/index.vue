<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { fetchAbout } from '@/api/about'
import Skeleton from '@/components/skeleton/skeleton.vue'
import { appVersion, techStack } from '@/data/about'
import type { AboutData, AboutInfo } from '@/types/about'
import { defaultShareAppMessage, defaultShareTimeline } from '@/utils/share'
import { useThemeClass } from '@/utils/theme'

const themeClass = useThemeClass()
const about = ref<AboutData | null>(null)
const loading = ref(true)
const error = ref('')
const copyright = computed(() => `${new Date().getFullYear()} © ${about.value?.author || '棋'}`)

const blogInfo = computed<AboutInfo[]>(() => {
  if (!about.value) return []
  return [
    { label: '站点名称', value: about.value.siteName, icon: 'window-fill' },
    { label: '作者', value: about.value.author, icon: 'account-circle-fill' },
    { label: '小程序版本', value: appVersion, icon: 'notification-fill' },
    {
      label: '网站地址',
      value: about.value.siteUrl.replace(/^https?:\/\//i, '').replace(/\/$/, ''),
      icon: 'links-fill',
      action: 'copy',
    },
  ]
})

const contactInfo = computed<AboutInfo[]>(() => {
  if (!about.value) return []
  return [
    { label: '邮箱', value: about.value.email, icon: 'mail-fill', action: 'copy' },
  ]
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    about.value = await fetchAbout()
  }
  catch (e) {
    console.error(e)
    error.value = e instanceof Error ? e.message : '关于信息加载失败'
  }
  finally {
    loading.value = false
  }
}

onLoad(load)
onShareAppMessage(() => defaultShareAppMessage('/pages/about/index'))
onShareTimeline(() => defaultShareTimeline())

// 点击可复制条目：复制值到剪贴板
function onItem(item: AboutInfo) {
  if (item.action !== 'copy') return
  uni.setClipboardData({
    data: item.value,
    success: () => uni.showToast({ title: `已复制${item.label}`, icon: 'none' }),
  })
}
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
          关于
        </text>
        <view class="w-56rpx h-6rpx mt-12rpx rounded-3rpx bg-brand" />
      </view>
    </view>

    <view class="space-y-40rpx">
      <!-- 加载 / 错误态 -->
      <view v-if="loading">
        <skeleton type="about" />
      </view>
      <view
        v-else-if="error"
        class="text-base text-muted text-center"
      >
        {{ error }}
      </view>

      <template v-else>
        <!-- 博客信息 -->
        <view>
          <view class="mb-24rpx">
            <text class="text-xl font-bold tracking-snug text-ink">
              博客信息
            </text>
          </view>
          <view class="border-1rpx border-solid border-border rounded-lg overflow-hidden">
            <view
              v-for="(item, i) in blogInfo"
              :key="item.label"
              class="flex items-center px-28rpx py-26rpx trans-bg"
              :class="i < blogInfo.length - 1 ? 'hairline-b' : ''"
              :hover-class="item.action === 'copy' ? 'press-bg-line' : ''"
              :hover-stay-time="80"
              @tap="onItem(item)"
            >
              <view class="flex-center w-56rpx h-56rpx text-brand flex-shrink-0">
                <wd-icon
                  class-prefix="ri"
                  :name="item.icon"
                  custom-class="text-lg"
                />
              </view>
              <text class="text-md text-muted">
                {{ item.label }}
              </text>
              <text class="flex-1 ml-16rpx text-md font-500 text-ink text-right">
                {{ item.value }}
              </text>
              <view
                v-if="item.action === 'copy'"
                class="ml-12rpx text-muted flex-shrink-0"
              >
                <wd-icon
                  class-prefix="ri"
                  name="arrow-right-s-line"
                  custom-class="text-md"
                />
              </view>
            </view>
          </view>
        </view>

        <!-- 联系方式 -->
        <view>
          <view class="mb-24rpx">
            <text class="text-xl font-bold tracking-snug text-ink">
              联系方式
            </text>
          </view>
          <view class="border-1rpx border-solid border-border rounded-lg overflow-hidden">
            <view
              v-for="item in contactInfo"
              :key="item.label"
              class="flex items-center px-28rpx py-26rpx trans-bg"
              hover-class="press-bg-line"
              :hover-stay-time="80"
              @tap="onItem(item)"
            >
              <view class="flex-center w-56rpx h-56rpx text-brand flex-shrink-0">
                <wd-icon
                  class-prefix="ri"
                  :name="item.icon"
                  custom-class="text-lg"
                />
              </view>
              <text class="text-md text-muted">
                {{ item.label }}
              </text>
              <text class="flex-1 ml-16rpx text-md font-500 text-ink text-right">
                {{ item.value }}
              </text>
              <view class="ml-12rpx text-muted flex-shrink-0">
                <wd-icon
                  class-prefix="ri"
                  name="arrow-right-s-line"
                  custom-class="text-md"
                />
              </view>
            </view>
          </view>
        </view>

        <!-- 技术栈 -->
        <view>
          <view class="mb-24rpx">
            <text class="text-xl font-bold tracking-snug text-ink">
              技术栈
            </text>
          </view>
          <view class="border-1rpx border-solid border-border rounded-lg overflow-hidden px-28rpx pt-28rpx pb-32rpx">
            <view class="flex flex-wrap gap-16rpx">
              <view
                v-for="t in techStack"
                :key="t.name"
                class="flex items-center gap-10rpx px-22rpx py-10rpx rounded-sm bg-line text-sm text-ink"
              >
                <image
                  class="w-30rpx h-30rpx flex-shrink-0"
                  :src="t.logo"
                  mode="aspectFit"
                />
                {{ t.name }}
              </view>
            </view>
          </view>
        </view>

        <!-- 版权 -->
        <view class="text-center">
          <text class="text-xs tracking-wider text-muted">
            {{ copyright }}
          </text>
        </view>
      </template>
    </view>
  </view>
</template>
