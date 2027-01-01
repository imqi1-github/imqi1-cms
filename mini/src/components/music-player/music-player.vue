<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { fetchMusic } from '@/api/music'
import type { MiniMusic } from '@/types/music'

// 歌单播放器：后端返回完整歌单，端上展示可点选切换的列表。
// 小程序无 APlayer，用 uni.createInnerAudioContext 自建 UI + 播放控制。
const props = defineProps<{
  server: string
  mediaType: string
  id: string
}>()

const songs = ref<MiniMusic[]>([])
const currentIndex = ref(0)
const loading = ref(true)
const error = ref('')
const songErr = ref('') // 单曲播放失败——仅提示，不覆盖播放器/列表，列表仍可重试/切歌

const playing = ref(false)
const duration = ref(0)
const current = ref(0)

// 当前播放的歌曲
const song = computed<MiniMusic | null>(() => songs.value[currentIndex.value] ?? null)
// 是否为歌单（多首才显示列表）
const hasList = computed(() => songs.value.length > 1)

let audio: UniApp.InnerAudioContext | null = null

// 秒 → m:ss
function formatTime(sec: number) {
  if (!sec || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

// 销毁旧实例并为指定歌曲重建 audio；autoPlay 为 true 时创建后立即播放。
function setupAudio(src: string, autoPlay: boolean) {
  if (audio) {
    audio.destroy()
    audio = null
  }
  current.value = 0
  duration.value = 0
  songErr.value = ''

  audio = uni.createInnerAudioContext()
  audio.src = src
  audio.onPlay(() => { playing.value = true })
  audio.onPause(() => { playing.value = false })
  audio.onStop(() => { playing.value = false })
  audio.onEnded(() => {
    playing.value = false
    current.value = 0
    // 歌单内自动播放下一首（最后一首播完则停在原地）
    if (hasList.value && currentIndex.value < songs.value.length - 1) {
      playSong(currentIndex.value + 1)
    }
  })
  audio.onTimeUpdate(() => {
    if (!audio) return
    current.value = audio.currentTime
    duration.value = audio.duration
  })
  audio.onError(() => { playing.value = false; current.value = 0; songErr.value = '该歌曲播放失败，请重试或切换' })

  if (autoPlay) audio.play()
}

// 切换到列表中的某一首：同一首则切换播放/暂停，不同首则重建并自动播放。
function playSong(index: number) {
  const target = songs.value[index]
  if (!target || !target.url) return

  if (index === currentIndex.value && audio) {
    toggle()
    return
  }
  currentIndex.value = index
  setupAudio(target.url, true)
}

function toggle() {
  if (!audio) return
  if (playing.value) audio.pause()
  else audio.play()
}

let disposed = false

onMounted(() => {
  fetchMusic(props.server, props.mediaType, props.id)
    .then((res) => {
      if (disposed) return
      const list = (res.list ?? []).filter(item => item && item.url)
      if (list.length === 0) {
        error.value = '未找到可播放的音乐'
        return
      }
      songs.value = list
      currentIndex.value = 0
      // 首曲预置 audio，但不自动播放（等用户点击）
      setupAudio(list[0].url, false)
    })
    .catch((e: unknown) => {
      if (disposed) return
      error.value = e instanceof Error ? e.message : '音乐加载失败'
    })
    .finally(() => {
      if (disposed) return
      loading.value = false
    })
})

onBeforeUnmount(() => {
  disposed = true
  if (audio) {
    audio.destroy()
    audio = null
  }
})
</script>

<template>
  <view class="my-32rpx space-y-16rpx">
    <!-- 加载 / 错误态 -->
    <view
      v-if="loading"
      class="p-40rpx text-base text-muted text-center bg-card border-1rpx border-solid border-border rounded-md"
    >
      音乐加载中…
    </view>
    <view
      v-else-if="error"
      class="p-40rpx text-base text-muted text-center bg-card border-1rpx border-solid border-border rounded-md"
    >
      {{ error }}
    </view>

    <view
      v-else-if="song"
      class="flex items-center p-24rpx bg-card border-1rpx border-solid border-border rounded-md"
    >
      <view class="flex-1 min-w-0">
        <view class="flex items-baseline mb-12rpx">
          <text class="truncate text-md font-600 text-ink">
            {{ song.name }}
          </text>
          <text class="flex-shrink-0 ml-12rpx overflow-hidden text-xs text-muted truncate">
            {{ song.artist }}
          </text>
        </view>

        <text
          v-if="songErr"
          class="block mt-8rpx text-xs text-danger"
        >
          {{ songErr }}
        </text>

        <view class="flex items-center">
          <view
            class="flex-center flex-shrink-0 w-56rpx h-56rpx bg-brand rounded-full"
            hover-class="press-dim-85"
            :hover-stay-time="80"
            :aria-label="playing ? '暂停' : '播放'"
            @tap="toggle"
          >
            <!-- 纯 CSS 绘制播放/暂停图标，避免使用 emoji -->
            <view
              v-if="playing"
              class="flex-center"
            >
              <view class="w-6rpx h-22rpx bg-white rounded-2rpx" />
              <view class="w-6rpx h-22rpx bg-white rounded-2rpx ml-6rpx" />
            </view>
            <view
              v-else
              class="music-play-triangle"
            />
          </view>

          <text class="flex-shrink-0 ml-20rpx text-xs text-muted">
            {{ formatTime(current) }} / {{ formatTime(duration) }}
          </text>
        </view>
      </view>
    </view>

    <!-- 歌单列表（多首才展示，可点选切换） -->
    <scroll-view
      v-if="!loading && !error && hasList"
      class="max-h-480rpx bg-card border-1rpx border-solid border-border rounded-md"
      scroll-y
    >
      <view
        v-for="(item, index) in songs"
        :key="index"
        class="flex items-center px-24rpx py-20rpx"
        :class="index < songs.length - 1 ? 'hairline-b' : ''"
        hover-class="press-dim-85"
        :hover-stay-time="80"
        @tap="playSong(index)"
      >
        <!-- 当前曲：播放中显示动态条，暂停显示播放三角 -->
        <view class="flex-center flex-shrink-0 w-40rpx h-40rpx mr-20rpx">
          <view
            v-if="index === currentIndex && playing"
            class="flex items-end justify-center h-26rpx"
          >
            <view class="w-4rpx h-full bg-brand rounded-2rpx animate-wave" />
            <view class="w-4rpx h-full bg-brand rounded-2rpx ml-4rpx animate-wave wave-delay-2" />
            <view class="w-4rpx h-full bg-brand rounded-2rpx ml-4rpx animate-wave wave-delay-3" />
          </view>
          <view
            v-else
            class="text-sm text-muted"
          >
            {{ index + 1 }}
          </view>
        </view>
        <text
          class="truncate text-base"
          :class="index === currentIndex ? 'text-brand font-600' : 'text-ink'"
        >
          {{ item.name }}
        </text>
        <text class="flex-shrink-0 ml-16rpx overflow-hidden max-w-p40 text-xs text-muted truncate">
          {{ item.artist }}
        </text>
      </view>
    </scroll-view>
  </view>
</template>
