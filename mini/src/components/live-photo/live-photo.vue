<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { previewImageWithSave } from '@/utils/image'
import { cleanLivePhotoUrl, extractLivePhotoMedia, releaseLivePhotoVideo } from '@/utils/live-photo'

// 实况照片（点击播放）。小程序 <video> 是原生组件、层级最高，无法像 web 那样在图片上
// 做悬浮交叉淡入，故采用「点击播放按钮后视频覆盖静态图播放，播完回到静态图」的交互。
// 视频段在首次点击时才拉取切分（省流量），提取结果缓存，二次点击直接复用。
const props = withDefaults(
  defineProps<{
    /** 实况照片地址（可含 #live 锚点，组件内部会清理） */
    src: string
    /** 无障碍描述 / 图片说明 */
    alt?: string
    /** 底层 <image> 的裁剪模式，与 uni image 的 mode 一致 */
    mode?: string
    /**
     * 是否填满父容器高度：
     * - true：封面场景，父级已定高（如轮播/头部封面），图片与视频均 100% 填充
     * - false：正文场景，用 widthFix 由宽度推高度，视频按图片真实宽高比定高
     */
    fill?: boolean
    /**
     * 圆角值（CSS 尺寸，如 '12rpx'）。原生 <video> 不受父级 overflow/border-radius 裁剪，
     * 需把圆角直接加到 video 自身；同时给容器与静态图加同值，视觉统一。
     */
    radius?: string
    /**
     * 透传标识：随 load 事件原样带回，供列表场景（如瀑布流）识别是哪张图。
     * 小程序端组件事件无法用引用循环变量的内联箭头绑定，改用此 tag 回传下标。
     */
    tag?: number
  }>(),
  {
    alt: '',
    mode: 'widthFix',
    fill: false,
    radius: '',
    tag: -1,
  },
)

// 尺寸事件：把静态图测得的原始宽高透传出去（供瀑布流按比例分列），并带回 tag
const emit = defineEmits<{
  load: [payload: { width: number, height: number, tag: number }]
}>()

// 清理后的静态图地址（去掉 #live）：优先用提取阶段回填的地址，否则由 src 推导。
// 用 computed + null 保护，避免 props.src 未就绪（undefined）时崩溃。
const resolvedImageSrc = ref<string | null>(null)
const imageSrc = computed(() => resolvedImageSrc.value ?? cleanLivePhotoUrl(props.src))

const videoSrc = ref<string | null>(null)
const playing = ref(false)
const loading = ref(false)
// 视频首帧是否已就绪：原生 <video> 从 autoplay 到首帧解码完成有黑屏间隙，
// 就绪前保持视频透明、只显示底层静态图，就绪后再淡入，消除黑屏。
const videoReady = ref(false)
// 加载中：点击播放后，视频提取（loading）或首帧尚未就绪期间均显示加载态，
// 播放按钮换成旋转 spinner，给用户明确反馈，直到画面真正出现。
const buffering = computed(() => loading.value || (playing.value && !videoReady.value))
// 图片真实宽高比（宽/高），正文场景据此给视频容器定高
const aspectRatio = ref<string>('')

// 底层图片加载完成：记录宽高比（正文场景给视频容器定高）并向外透传尺寸
function onImageLoad(e: Event) {
  const detail = (e as unknown as { detail?: { width?: number, height?: number } }).detail
  const w = detail?.width
  const h = detail?.height
  if (!w || !h) return
  if (!props.fill) aspectRatio.value = `${w} / ${h}`
  emit('load', { width: w, height: h, tag: props.tag })
}

async function ensureVideo(): Promise<string | null> {
  if (videoSrc.value) return videoSrc.value
  const requested = props.src
  loading.value = true
  try {
    const media = await extractLivePhotoMedia(requested)
    if (props.src !== requested) {
      // 等待期间换过图：结果作废，就地释放，别把旧图的视频挂到新图上
      releaseLivePhotoVideo(media.videoSrc)
      return null
    }
    resolvedImageSrc.value = media.imageSrc
    videoSrc.value = media.videoSrc
    return media.videoSrc
  }
  finally {
    loading.value = false
  }
}

async function play() {
  if (buffering.value) return
  const requested = props.src
  const src = await ensureVideo()
  if (!src || props.src !== requested) {
    // 无内嵌视频（非实况或提取失败）：退化为普通图片预览
    previewImageWithSave([imageSrc.value], imageSrc.value)
    return
  }
  videoReady.value = false
  playing.value = true
}

// 视频首帧渲染出来（时间开始走动）后再淡入，避免解码前的原生黑底
function onTimeUpdate() {
  if (!videoReady.value) videoReady.value = true
}

// 视频播完回到静态图
function onEnded() {
  playing.value = false
  videoReady.value = false
}

// 视频解码/播放失败：收起播放态、释放坏源并退化为静态图预览，避免永久 spinner（与 web 端 @error 降级一致）
function onVideoError() {
  playing.value = false
  videoReady.value = false
  if (videoSrc.value) {
    releaseLivePhotoVideo(videoSrc.value)
    videoSrc.value = null
  }
  uni.showToast({ title: '视频解码失败，已切换到图片', icon: 'none' })
}

// 点击图片：弹出预览/保存菜单。播放改由播放按钮触发，二者互不干扰。
function onPreview() {
  if (playing.value) return
  previewImageWithSave([imageSrc.value], imageSrc.value)
}

// 父级按位置复用实例换 src（如 swiper 按索引 key）时，旧图的提取结果与播放态全部作废
watch(() => props.src, () => {
  releaseLivePhotoVideo(videoSrc.value)
  videoSrc.value = null
  resolvedImageSrc.value = null
  playing.value = false
  videoReady.value = false
})

onBeforeUnmount(() => {
  releaseLivePhotoVideo(videoSrc.value)
})
</script>

<template>
  <view
    class="relative block overflow-hidden bg-line"
    :style="{
      ...(!fill && aspectRatio ? { aspectRatio } : {}),
      ...(radius ? { borderRadius: radius } : {}),
    }"
    @tap="onPreview"
  >
    <!-- 静态图：播放时保留在底层，避免视频加载间隙露白 -->
    <image
      class="block w-full"
      :class="fill ? 'h-full' : ''"
      :src="imageSrc"
      :mode="mode"
      :style="radius ? { borderRadius: radius } : undefined"
      @load="onImageLoad"
    />

    <!-- 视频：点击后覆盖静态图自动播放，播完回到静态图。
         首帧就绪前保持透明（露出底层静态图），就绪后淡入，消除原生 <video> 的黑屏间隙；
         poster 设为静态图作为双重保险；圆角直接加在 video 上（原生组件不受父级 overflow 裁剪）。 -->
    <video
      v-if="playing && videoSrc"
      class="absolute top-0 right-0 bottom-0 left-0 w-full h-full trans-video"
      :class="videoReady ? 'opacity-100' : 'opacity-0'"
      :src="videoSrc"
      :poster="imageSrc"
      :autoplay="true"
      :controls="false"
      :show-center-play-btn="false"
      :show-fullscreen-btn="false"
      :enable-progress-gesture="false"
      object-fit="cover"
      :style="radius ? { borderRadius: radius } : undefined"
      @timeupdate="onTimeUpdate"
      @ended="onEnded"
      @error="onVideoError"
    />

    <!-- 「实况」标识（未播放时显示） -->
    <view
      v-if="!playing"
      class="absolute top-16rpx left-16rpx z-2 flex items-center px-14rpx py-5rpx text-xs text-white pointer-events-none bg-overlay35 rounded-pill"
    >
      <!-- CSS 同心圆点（实况标识），替代 emoji -->
      <view class="box-border flex-center w-18rpx h-18rpx mr-5rpx border-2rpx border-solid border-white rounded-full">
        <view class="w-6rpx h-6rpx bg-white rounded-full" />
      </view>
      <text>实况</text>
    </view>

    <!-- 播放按钮：点击播放实况视频（.stop 阻止冒泡到容器的图片预览）。
         视频画面出现前一直显示；加载/首帧解码期间显示旋转 spinner，否则显示播放三角。 -->
    <view
      v-if="!videoReady"
      class="absolute right-16rpx bottom-16rpx z-2 flex-center w-50rpx h-50rpx bg-overlay35 rounded-full"
      hover-class="press-overlay55"
      :hover-stay-time="80"
      @tap.stop="play"
    >
      <!-- 加载中：CSS 旋转 spinner -->
      <view
        v-if="buffering"
        class="spinner-ring animate-photo-spin"
      />
      <!-- 空闲：CSS 播放三角 -->
      <view
        v-else
        class="play-triangle"
      />
    </view>
  </view>
</template>
