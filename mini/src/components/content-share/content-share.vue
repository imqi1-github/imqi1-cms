<script setup lang="ts">
import { computed, getCurrentInstance, ref, watch } from 'vue'
import { fetchContentQrcode } from '@/api/qrcode'
import { siteConfig } from '@/site.config'
import type { ContentDetail } from '@/types/content'
import { saveImageFileToAlbum } from '@/utils/image'
import { cleanLivePhotoUrl } from '@/utils/live-photo'
import { writeBase64Image } from '@/utils/share'

const props = defineProps<{
  modelValue: boolean
  content: ContentDetail | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const visible = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

// 仅微信小程序支持 open-type="share" 原生转发
let canNativeShare = false
// #ifdef MP-WEIXIN
canNativeShare = true
// #endif

const POSTER_CANVAS_ID = 'contentPosterCanvas'
const POSTER_W = 320
const POSTER_H = 500
const COVER_H = 210
const PAD = 22
const CONTENT_W = POSTER_W - PAD * 2

const instance = getCurrentInstance()
const mode = ref<'menu' | 'poster'>('menu')
const posterGenerating = ref(false)
const posterPath = ref('')
const posterError = ref('')
const qrAvailable = ref(false)
const qrFilePath = ref('')
let cachedCid = 0

function resetPosterCache() {
  posterPath.value = ''
  posterError.value = ''
  qrAvailable.value = false
  qrFilePath.value = ''
}

watch(() => props.content?.id, (id) => {
  const next = id ?? 0
  if (next !== cachedCid) {
    cachedCid = next
    resetPosterCache()
  }
})

watch(() => props.modelValue, (open) => {
  if (open) mode.value = 'menu'
})

function close() {
  visible.value = false
}

function copyLink() {
  const url = props.content?.url
  if (!url) {
    uni.showToast({ title: '链接暂不可用', icon: 'none' })
    return
  }
  uni.setClipboardData({
    data: url,
    success: () => {
      uni.showToast({ title: '链接已复制', icon: 'none' })
      close()
    },
  })
}

function openPoster() {
  mode.value = 'poster'
  if (!posterPath.value && !posterGenerating.value) generatePoster()
}

function backToMenu() {
  mode.value = 'menu'
}

function measureText(ctx: ReturnType<typeof uni.createCanvasContext>, text: string) {
  const metrics = ctx.measureText(text) as unknown as { width?: number }
  return Number(metrics?.width) || 0
}

function wrapLines(
  ctx: ReturnType<typeof uni.createCanvasContext>,
  text: string,
  maxWidth: number,
  maxLines: number,
) {
  const clean = (text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const chars = Array.from(clean)
  const lines: string[] = []
  let index = 0
  while (index < chars.length && lines.length < maxLines) {
    let line = ''
    while (index < chars.length) {
      const next = line + chars[index]
      if (line && measureText(ctx, next) > maxWidth) break
      line = next
      index++
    }
    lines.push(line)
  }
  if (index < chars.length && lines.length) {
    let last = lines[lines.length - 1]
    while (last && measureText(ctx, `${last}…`) > maxWidth) last = last.slice(0, -1)
    lines[lines.length - 1] = `${last}…`
  }
  return lines
}

function loadImageInfo(src: string) {
  return new Promise<{ path: string, width: number, height: number }>((resolve, reject) => {
    uni.getImageInfo({
      src,
      success: res => resolve({ path: res.path || src, width: res.width, height: res.height }),
      fail: err => reject(new Error(err.errMsg || '图片加载失败')),
    })
  })
}

async function generatePoster() {
  const item = props.content
  if (!item || posterGenerating.value) return
  posterGenerating.value = true
  posterError.value = ''
  posterPath.value = ''
  qrAvailable.value = false
  qrFilePath.value = ''
  try {
    let qrPath = ''
    try {
      const qr = await fetchContentQrcode(item.id)
      if (qr.available && qr.dataUrl) {
        qrAvailable.value = true
        qrPath = await writeBase64Image(qr.dataUrl, qr.dataUrl.startsWith('data:image/png') ? 'png' : 'jpg')
        qrFilePath.value = qrPath
      }
    }
    catch (e) {
      console.error(e)
    }

    let cover: { path: string, width: number, height: number } | null = null
    if (item.cover) {
      try {
        cover = await loadImageInfo(cleanLivePhotoUrl(item.cover))
      }
      catch (e) {
        console.error(e)
      }
    }

    const ctx = uni.createCanvasContext(POSTER_CANVAS_ID, instance?.proxy)
    drawPoster(ctx, item, cover, qrPath)
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        resolve()
      }
      ctx.draw(false, finish)
      setTimeout(finish, 1200)
    })
    posterPath.value = await exportPoster()
  }
  catch (e) {
    console.error(e)
    posterError.value = e instanceof Error ? e.message : '海报生成失败'
  }
  finally {
    posterGenerating.value = false
  }
}

function drawPoster(
  ctx: ReturnType<typeof uni.createCanvasContext>,
  item: ContentDetail,
  cover: { path: string, width: number, height: number } | null,
  qrPath: string,
) {
  ctx.setTextAlign('left')
  ctx.setTextBaseline('top')
  ctx.setFillStyle('#ffffff')
  ctx.fillRect(0, 0, POSTER_W, POSTER_H)

  if (cover && cover.width > 0 && cover.height > 0) {
    const scale = Math.max(POSTER_W / cover.width, COVER_H / cover.height)
    const drawW = cover.width * scale
    const drawH = cover.height * scale
    ctx.drawImage(
      cover.path,
      (POSTER_W - drawW) / 2,
      (COVER_H - drawH) / 2,
      drawW,
      drawH,
    )
  }
  else {
    ctx.setFillStyle('#1677ff')
    ctx.fillRect(0, 0, POSTER_W, COVER_H)
    const initial = item.title.trim().charAt(0) || siteConfig.siteName.charAt(0) || 'I'
    ctx.setFillStyle('#ffffff')
    ctx.font = 'bold 76px sans-serif'
    ctx.setTextAlign('center')
    ctx.setTextBaseline('middle')
    ctx.fillText(initial, POSTER_W / 2, COVER_H / 2)
    ctx.setTextAlign('left')
    ctx.setTextBaseline('top')
  }

  // 正文白底覆盖封面溢出部分，等同一张按封面高度裁切的图
  ctx.setFillStyle('#ffffff')
  ctx.fillRect(0, COVER_H, POSTER_W, POSTER_H - COVER_H)

  ctx.setFillStyle('#1677ff')
  ctx.fillRect(PAD, COVER_H + 18, 26, 3)

  const titleTop = COVER_H + 34
  ctx.setFillStyle('#1f1f1f')
  ctx.font = 'bold 20px sans-serif'
  const titleLines = wrapLines(ctx, item.title, CONTENT_W, 2)
  let cursorY = titleTop
  for (const line of titleLines) {
    ctx.fillText(line, PAD, cursorY)
    cursorY += 28
  }

  if (item.description) {
    ctx.setFillStyle('#595959')
    ctx.font = '13px sans-serif'
    const descLines = wrapLines(ctx, item.description, CONTENT_W, 2)
    cursorY += 6
    for (const line of descLines) {
      ctx.fillText(line, PAD, cursorY)
      cursorY += 20
    }
  }

  const dividerY = POSTER_H - 96
  ctx.setFillStyle('#ececec')
  ctx.fillRect(PAD, dividerY, CONTENT_W, 1)

  const qrSize = 68
  const qrX = POSTER_W - PAD - qrSize
  const qrY = dividerY + 12
  if (qrPath) {
    ctx.drawImage(qrPath, qrX, qrY, qrSize, qrSize)
  }
  else {
    ctx.setFillStyle('#e8f2ff')
    ctx.fillRect(qrX, qrY, qrSize, qrSize)
    ctx.setFillStyle('#1677ff')
    ctx.font = 'bold 12px sans-serif'
    ctx.setTextAlign('center')
    ctx.setTextBaseline('middle')
    ctx.fillText('扫码', qrX + qrSize / 2, qrY + qrSize / 2 - 8)
    ctx.fillText('阅读', qrX + qrSize / 2, qrY + qrSize / 2 + 8)
    ctx.setTextAlign('left')
    ctx.setTextBaseline('top')
  }

  ctx.setTextAlign('left')
  ctx.setTextBaseline('top')
  ctx.setFillStyle('#1f1f1f')
  ctx.font = 'bold 15px sans-serif'
  ctx.fillText(siteConfig.siteName, PAD, dividerY + 10)

  ctx.setFillStyle('#8c8c8c')
  ctx.font = '11px sans-serif'
  ctx.fillText(qrAvailable.value ? '长按识别小程序码阅读全文' : `访问 ${siteConfig.siteUrl.replace(/^https?:\/\//i, '')} 阅读全文`, PAD, dividerY + 36)

  if (item.publishedAt) {
    ctx.font = '10px sans-serif'
    ctx.fillText(item.publishedAt, PAD, dividerY + 56)
  }
}

function exportPoster() {
  return new Promise<string>((resolve, reject) => {
    uni.canvasToTempFilePath({
      canvasId: POSTER_CANVAS_ID,
      x: 0,
      y: 0,
      width: POSTER_W,
      height: POSTER_H,
      destWidth: POSTER_W * 2,
      destHeight: POSTER_H * 2,
      fileType: 'png',
      success: res => resolve(res.tempFilePath),
      fail: err => reject(new Error(err.errMsg || '海报导出失败')),
    }, instance?.proxy)
  })
}

function savePoster() {
  saveImageFileToAlbum(posterPath.value, '海报已保存')
}

function saveQr() {
  saveImageFileToAlbum(qrFilePath.value, '小程序码已保存')
}

function previewPoster() {
  if (!posterPath.value) return
  uni.previewImage({ urls: [posterPath.value], current: posterPath.value })
}
</script>

<template>
  <view>
    <canvas
      :id="POSTER_CANVAS_ID"
      :canvas-id="POSTER_CANVAS_ID"
      class="poster-canvas"
      :style="{ width: `${POSTER_W}px`, height: `${POSTER_H}px` }"
    />

    <wd-popup
      v-model="visible"
      position="bottom"
      :z-index="110"
      safe-area-inset-bottom
    >
      <view class="bg-bg text-ink">
        <!-- 分享菜单 -->
        <template v-if="mode === 'menu'">
          <view class="px-40rpx pt-32rpx pb-16rpx text-center">
            <text class="text-lg font-bold text-ink">
              分享文章
            </text>
            <text class="block mt-10rpx overflow-hidden text-sm text-muted truncate">
              {{ content?.title }}
            </text>
          </view>

          <view class="flex items-start justify-around px-40rpx pt-24rpx pb-40rpx">
            <view
              v-if="canNativeShare"
              class="flex flex-col items-center gap-14rpx w-140rpx"
            >
              <button
                class="btn-reset flex-center w-104rpx h-104rpx m-0 p-0 bg-brand-soft rounded-full leading-none"
                open-type="share"
                hover-class="press-dim-85"
                :hover-stay-time="80"
                @tap="close"
              >
                <wd-icon
                  class-prefix="ri"
                  name="share-forward-line"
                  custom-class="text-xl text-brand"
                />
              </button>
              <text class="text-sm text-ink-2">
                转发给朋友
              </text>
            </view>

            <view
              class="flex flex-col items-center gap-14rpx w-140rpx"
              @tap="copyLink"
            >
              <view
                class="flex-center w-104rpx h-104rpx bg-brand-soft rounded-full border-1rpx border-solid border-transparent trans-border"
                hover-class="press-border-brand"
                :hover-stay-time="80"
              >
                <wd-icon
                  class-prefix="ri"
                  name="links-line"
                  custom-class="text-xl text-brand"
                />
              </view>
              <text class="text-sm text-ink-2">
                复制链接
              </text>
            </view>

            <view
              class="flex flex-col items-center gap-14rpx w-140rpx"
              @tap="openPoster"
            >
              <view
                class="flex-center w-104rpx h-104rpx bg-brand-soft rounded-full border-1rpx border-solid border-transparent trans-border"
                hover-class="press-border-brand"
                :hover-stay-time="80"
              >
                <wd-icon
                  class-prefix="ri"
                  name="image-line"
                  custom-class="text-xl text-brand"
                />
              </view>
              <text class="text-sm text-ink-2">
                生成海报
              </text>
            </view>
          </view>
        </template>

        <!-- 海报 -->
        <template v-else>
          <view class="flex items-center justify-between px-32rpx pt-24rpx pb-16rpx">
            <view
              class="flex items-center gap-6rpx px-12rpx py-8rpx text-base text-ink-2 border-1rpx border-solid border-transparent rounded-sm trans-border"
              hover-class="press-border-brand"
              :hover-stay-time="80"
              @tap="backToMenu"
            >
              <wd-icon
                class-prefix="ri"
                name="arrow-left-s-line"
                custom-class="text-base"
              />
              <text>返回</text>
            </view>
            <text class="text-md font-600 text-ink">
              分享海报
            </text>
            <view class="w-100rpx" />
          </view>

          <view class="flex-center px-32rpx min-h-460rpx">
            <view
              v-if="posterGenerating"
              class="flex flex-col items-center gap-16rpx text-sm text-muted"
            >
              <view class="loader-ring animate-photo-spin" />
              <text>海报生成中…</text>
            </view>
            <view
              v-else-if="posterError"
              class="flex flex-col items-center gap-20rpx text-sm text-muted"
            >
              <text>{{ posterError }}</text>
              <view
                class="box-border px-28rpx py-12rpx text-sm text-brand bg-brand-soft rounded-pill border-1rpx border-solid border-transparent trans-border"
                hover-class="press-border-brand"
                :hover-stay-time="80"
                @tap="generatePoster"
              >
                重新生成
              </view>
            </view>
            <image
              v-else-if="posterPath"
              class="block w-560rpx max-w-full rounded-md border-1rpx border-solid border-border"
              :src="posterPath"
              mode="widthFix"
              @tap="previewPoster"
            />
          </view>

          <view
            v-if="posterPath"
            class="flex items-center gap-20rpx px-40rpx pt-24rpx pb-40rpx"
          >
            <view
              class="box-border flex-1 flex-center py-20rpx text-base font-600 text-white bg-brand rounded-pill border-1rpx border-solid border-transparent trans-border"
              hover-class="press-border-brand-2"
              :hover-stay-time="80"
              @tap="savePoster"
            >
              保存海报
            </view>
            <view
              v-if="qrAvailable && qrFilePath"
              class="box-border flex-1 flex-center py-20rpx text-base font-600 text-brand bg-brand-soft rounded-pill border-1rpx border-solid border-transparent trans-border"
              hover-class="press-border-brand"
              :hover-stay-time="80"
              @tap="saveQr"
            >
              保存小程序码
            </view>
          </view>
        </template>
      </view>
    </wd-popup>
  </view>
</template>
