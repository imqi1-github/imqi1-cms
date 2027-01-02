<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  /** 是否开启多封面展示 */
  manyCovers?: boolean
  /** 封面总数；多封面角标显示 coverCount - 1 */
  coverCount?: number
  /** 关联足迹地点数量 */
  travelCount?: number
  /** 定位角标位置；right 且同时有多封面角标时上下堆叠在右上角，left 固定在左上角 */
  pinSide?: 'left' | 'right'
}>(), {
  manyCovers: false,
  coverCount: 0,
  travelCount: 0,
  pinSide: 'right',
})

const showGallery = computed(() => props.manyCovers && props.coverCount > 1)
const showPin = computed(() => props.travelCount > 0)

const galleryPosition = computed(() => 'top-12rpx right-12rpx')
const pinPosition = computed(() => {
  if (props.pinSide === 'left') return 'top-12rpx left-12rpx'
  return showGallery.value ? 'top-60rpx right-12rpx' : 'top-12rpx right-12rpx'
})
</script>

<template>
  <view
    v-if="showGallery || showPin"
    class="absolute top-0 right-0 bottom-0 left-0 z-2 pointer-events-none"
  >
    <view
      v-if="showGallery"
      class="absolute flex items-center gap-6rpx px-14rpx py-6rpx rounded-pill bg-overlay45 media-blur"
      :class="galleryPosition"
    >
      <wd-icon
        class-prefix="ri"
        name="gallery-line"
        custom-class="text-xs text-white"
      />
      <text class="text-xs font-600 leading-none text-white">
        +{{ coverCount - 1 }}
      </text>
    </view>
    <view
      v-if="showPin"
      class="absolute flex items-center gap-6rpx px-14rpx py-6rpx rounded-pill bg-overlay45 media-blur"
      :class="pinPosition"
    >
      <wd-icon
        class-prefix="ri"
        name="map-pin-line"
        custom-class="text-xs text-white"
      />
      <text class="text-xs font-600 leading-none text-white">
        {{ travelCount }}
      </text>
    </view>
  </view>
</template>
