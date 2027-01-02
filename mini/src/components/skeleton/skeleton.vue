<script setup lang="ts">
import { computed } from 'vue'

// 骨架屏：type 对应各页面的真实版式，rows 对应生产环境的典型条数，尺寸尽量对齐真实元素，减少加载完成后的布局偏移
// 更新日志每个骨架月份的各条日志包含的变更条数
const LOG_ENTRIES = [5, 4]

const props = withDefaults(defineProps<{
  type?: 'grid' | 'photo-grid' | 'list' | 'article-list' | 'chips' | 'travel' | 'avatars' | 'timeline' | 'logs' | 'detail' | 'detail-photo' | 'comments' | 'comment-list' | 'about'
  rows?: number
}>(), { type: 'list', rows: 3 })

// 图片分类封面高宽比（百分比）：模拟实拍照片以横图为主、夹杂竖图与方图的瀑布流起伏
const PHOTO_RATIO_PATTERN = [75, 133, 68, 106, 75, 68]

const photoColumns = computed(() => {
  const left: Array<{ key: number; ratio: number }> = []
  const right: Array<{ key: number; ratio: number }> = []
  let leftH = 0
  let rightH = 0
  for (let i = 0; i < props.rows; i++) {
    const ratio = PHOTO_RATIO_PATTERN[i % PHOTO_RATIO_PATTERN.length]!
    if (leftH <= rightH) {
      left.push({ key: i, ratio })
      leftH += ratio
    }
    else {
      right.push({ key: i, ratio })
      rightH += ratio
    }
  }
  return [left, right]
})
</script>

<template>
  <view class="w-full">
    <!-- 双列封面卡（首页） -->
    <view
      v-if="type === 'grid'"
      class="grid grid-cols-2 gap-20rpx"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="overflow-hidden border-1rpx border-solid border-border rounded-lg"
      >
        <view class="sk-bar h-200rpx" />
        <view class="px-22rpx pt-20rpx pb-24rpx">
          <view class="min-h-82rpx">
            <view class="sk-bar h-28rpx mb-12rpx rounded-6rpx" />
            <view class="sk-bar w-p70 h-28rpx rounded-6rpx" />
          </view>
          <view class="flex items-center gap-10rpx mt-14rpx">
            <view class="sk-bar flex-shrink-0 w-72rpx h-34rpx rounded-pill" />
            <view class="sk-bar w-p25 h-22rpx m-0 rounded-6rpx" />
          </view>
        </view>
      </view>
    </view>

    <!-- 双列封面瀑布流（图片分类） -->
    <view
      v-else-if="type === 'photo-grid'"
      class="flex gap-20rpx"
    >
      <view
        v-for="(col, ci) in photoColumns"
        :key="ci"
        class="box-border flex-1 min-w-0 flex flex-col gap-20rpx"
        :class="ci === 0 ? 'pr-6rpx' : 'pl-6rpx'"
      >
        <view
          v-for="item in col"
          :key="item.key"
          class="relative overflow-hidden border-1rpx border-solid border-border rounded-lg"
        >
          <view
            class="sk-bar w-full"
            :style="`padding-top:${item.ratio}%;`"
          />
        </view>
      </view>
    </view>

    <!-- 带方形封面的横向卡片（分类） -->
    <view v-else-if="type === 'list'">
      <view
        v-for="n in rows"
        :key="n"
        class="flex items-center mb-24rpx p-28rpx border-1rpx border-solid border-border rounded-lg"
      >
        <view class="sk-bar flex-shrink-0 w-176rpx h-116rpx mr-24rpx rounded-md" />
        <view class="flex-1 min-w-0">
          <view class="flex items-center justify-between">
            <view class="sk-bar w-128rpx h-32rpx m-0 rounded-6rpx" />
            <view class="sk-bar w-72rpx h-22rpx ml-16rpx rounded-6rpx" />
          </view>
          <view class="sk-bar w-p70 h-24rpx mt-12rpx rounded-6rpx" />
        </view>
      </view>
    </view>

    <!-- 单卡标题列表（普通分类详情） -->
    <view
      v-else-if="type === 'article-list'"
      class="overflow-hidden border-1rpx border-solid border-border rounded-lg"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="flex items-center p-28rpx"
      >
        <view class="sk-bar flex-shrink-0 w-176rpx h-116rpx mr-22rpx rounded-md" />
        <view class="flex-1 min-w-0">
          <view class="sk-bar h-28rpx rounded-6rpx" />
          <view class="sk-bar w-p30 h-22rpx mt-8rpx rounded-6rpx" />
        </view>
        <view class="sk-bar flex-shrink-0 w-28rpx h-28rpx ml-12rpx rounded-4rpx" />
      </view>
    </view>

    <!-- 足迹：卡片头 + 关联文章行 -->
    <view v-else-if="type === 'travel'">
      <view
        v-for="n in rows"
        :key="n"
        class="block mb-24rpx p-28rpx border-1rpx border-solid border-border rounded-lg"
      >
        <view class="flex items-center">
          <view class="sk-bar flex-shrink-0 w-104rpx h-104rpx mr-24rpx rounded-lg" />
          <view class="flex-1 min-w-0">
            <view class="sk-bar w-128rpx h-32rpx m-0 rounded-6rpx" />
            <view class="sk-bar w-p70 h-24rpx mt-12rpx rounded-6rpx" />
          </view>
        </view>
        <view class="mt-20rpx pt-20rpx">
          <view
            v-for="m in 2"
            :key="m"
            class="flex items-center py-16rpx"
          >
            <view class="sk-bar flex-shrink-0 w-30rpx h-30rpx mr-12rpx rounded-full" />
            <view class="sk-bar w-p60 h-28rpx m-0 rounded-6rpx" />
          </view>
        </view>
      </view>
    </view>

    <!-- 入口小按钮（分类页底部） -->
    <view
      v-else-if="type === 'chips'"
      class="flex flex-wrap gap-20rpx"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="flex items-center gap-12rpx px-28rpx py-20rpx border-1rpx border-solid border-border rounded-pill"
      >
        <view class="sk-bar flex-shrink-0 w-32rpx h-32rpx rounded-full" />
        <view
          class="sk-bar h-28rpx m-0 rounded-6rpx"
          :class="n === rows ? 'w-108rpx' : 'w-54rpx'"
        />
      </view>
    </view>

    <!-- 友链：两列头像 + 名称 + 域名 -->
    <view
      v-else-if="type === 'avatars'"
      class="flex flex-wrap"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="box-border flex flex-col items-center w-p50 p-8rpx"
      >
        <view class="sk-bar w-88rpx h-88rpx rounded-full" />
        <view class="sk-bar w-p56 h-28rpx mt-16rpx rounded-6rpx" />
        <view class="sk-bar w-p70 h-22rpx mt-6rpx rounded-6rpx" />
      </view>
    </view>

    <!-- 归档：月份标题 + 卡片内日期行 -->
    <view v-else-if="type === 'timeline'">
      <view
        v-for="n in rows"
        :key="n"
        :class="n < rows ? 'mb-36rpx' : ''"
      >
        <view class="flex items-center pr-16rpx pb-20rpx pl-8rpx">
          <view class="sk-bar w-p30 h-32rpx m-0 rounded-6rpx" />
          <view class="sk-bar flex-shrink-0 w-56rpx h-22rpx ml-auto rounded-pill" />
        </view>
        <view class="overflow-hidden border-1rpx border-solid border-border rounded-lg">
          <view
            v-for="m in 3"
            :key="m"
            class="flex items-center py-28rpx pr-28rpx pl-24rpx"
          >
            <view class="sk-bar flex-shrink-0 w-72rpx h-38rpx mr-22rpx rounded-6rpx" />
            <view class="sk-bar w-p60 h-28rpx m-0 rounded-6rpx" />
          </view>
        </view>
      </view>
    </view>

    <!-- 更新日志：月份标题 + 条数；每月多条日志，每条日志多条变更（日期 + 标签 + 文本） -->
    <view v-else-if="type === 'logs'">
      <view
        v-for="n in rows"
        :key="n"
        class="mb-36rpx"
      >
        <view class="flex items-center pb-20rpx">
          <view class="sk-bar w-p30 h-32rpx m-0 rounded-6rpx" />
          <view class="sk-bar flex-shrink-0 w-56rpx h-22rpx ml-auto rounded-pill" />
        </view>
        <view>
          <view
            v-for="(count, li) in LOG_ENTRIES"
            :key="li"
            class="py-20rpx"
          >
            <view class="flex h-36rpx items-center mb-12rpx">
              <view class="sk-bar w-64rpx h-24rpx rounded-6rpx" />
            </view>
            <view
              v-for="(e, ei) in count"
              :key="e"
              :class="ei < count - 1 ? 'mb-18rpx' : ''"
            >
              <view
                v-if="e % 2 === 0"
                class="flex h-45rpx items-center"
              >
                <view class="sk-bar w-full h-28rpx rounded-6rpx" />
              </view>
              <view class="flex h-45rpx items-center gap-12rpx">
                <view class="sk-bar flex-1 h-28rpx rounded-6rpx" />
                <view class="sk-bar flex-shrink-0 w-72rpx h-40rpx rounded-sm" />
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>

    <!-- 文章详情：封面 + 标题 + 段落（普通版式 / 图片版式） -->
    <view v-else-if="type === 'detail' || type === 'detail-photo'">
      <template v-if="type === 'detail'">
        <view class="sk-bar h-320rpx mb-28rpx rounded-md" />
        <view class="flex h-60rpx items-center">
          <view class="sk-bar w-p90 h-44rpx rounded-6rpx" />
        </view>
        <view class="flex h-60rpx items-center">
          <view class="sk-bar w-p60 h-44rpx rounded-6rpx" />
        </view>
        <view class="mt-16rpx sk-bar w-p30 h-24rpx rounded-6rpx" />
        <view class="flex items-center gap-16rpx mt-24rpx">
          <view class="sk-bar w-120rpx h-50rpx rounded-pill" />
          <view class="sk-bar w-80rpx h-24rpx rounded-6rpx" />
        </view>
      </template>
      <template v-else>
        <view class="sk-bar photo-hero" />
        <view class="mt-35rpx flex flex-col">
          <view class="mt-32rpx flex h-60rpx items-center">
            <view class="sk-bar w-p85 h-44rpx rounded-6rpx" />
          </view>
          <view class="mt-16rpx flex h-48rpx items-center">
            <view class="sk-bar w-p70 h-28rpx rounded-6rpx" />
          </view>
          <view class="mt-16rpx mb-24rpx flex h-30rpx items-center">
            <view class="sk-bar w-p30 h-24rpx rounded-6rpx" />
          </view>
          <view class="flex items-center gap-16rpx mb-24rpx">
            <view class="sk-bar w-120rpx h-50rpx rounded-pill" />
            <view class="sk-bar w-80rpx h-24rpx rounded-6rpx" />
          </view>
        </view>
      </template>
      <view class="mt-35rpx">
        <view
          v-for="n in rows"
          :key="n"
          class="mb-20rpx"
        >
          <view class="flex h-50rpx items-center">
            <view class="sk-bar w-full h-28rpx rounded-6rpx" />
          </view>
          <view class="flex h-50rpx items-center">
            <view class="sk-bar w-p80 h-28rpx rounded-6rpx" />
          </view>
        </view>
      </view>
    </view>

    <!-- 关于页：博客信息 4 行 + 联系方式 1 行 + 技术栈标签 + 版权（数据固定，与真实版式同构） -->
    <view
      v-else-if="type === 'about'"
      class="space-y-40rpx"
    >
      <view>
        <view class="mb-24rpx flex h-50rpx items-center">
          <view class="sk-bar w-144rpx h-36rpx rounded-6rpx" />
        </view>
        <view class="overflow-hidden border-1rpx border-solid border-border rounded-lg">
          <view
            v-for="n in 4"
            :key="n"
            class="flex items-center px-28rpx py-26rpx"
            :class="n < 4 ? 'hairline-b' : ''"
          >
            <view class="flex-center flex-shrink-0 w-56rpx h-56rpx mr-16rpx">
              <view class="sk-bar w-36rpx h-36rpx rounded-full" />
            </view>
            <view class="sk-bar w-112rpx h-28rpx rounded-6rpx" />
            <view class="sk-bar w-p35 h-28rpx ml-auto rounded-6rpx" />
            <view
              v-if="n === 4"
              class="sk-bar flex-shrink-0 w-24rpx h-24rpx ml-12rpx rounded-4rpx"
            />
          </view>
        </view>
      </view>

      <view>
        <view class="mb-24rpx flex h-50rpx items-center">
          <view class="sk-bar w-144rpx h-36rpx rounded-6rpx" />
        </view>
        <view class="overflow-hidden border-1rpx border-solid border-border rounded-lg">
          <view class="flex items-center px-28rpx py-26rpx">
            <view class="flex-center flex-shrink-0 w-56rpx h-56rpx mr-16rpx">
              <view class="sk-bar w-36rpx h-36rpx rounded-full" />
            </view>
            <view class="sk-bar w-80rpx h-28rpx rounded-6rpx" />
            <view class="sk-bar w-p50 h-28rpx ml-auto rounded-6rpx" />
            <view class="sk-bar flex-shrink-0 w-24rpx h-24rpx ml-12rpx rounded-4rpx" />
          </view>
        </view>
      </view>

      <view>
        <view class="mb-24rpx flex h-50rpx items-center">
          <view class="sk-bar w-108rpx h-36rpx rounded-6rpx" />
        </view>
        <view class="box-border px-28rpx pt-28rpx pb-32rpx border-1rpx border-solid border-border rounded-lg">
          <view class="flex flex-wrap gap-16rpx">
            <view
              v-for="(w, n) in ['w-176rpx', 'w-148rpx', 'w-260rpx', 'w-176rpx', 'w-204rpx', 'w-128rpx', 'w-136rpx']"
              :key="n"
              class="sk-bar h-54rpx rounded-sm"
              :class="w"
            />
          </view>
        </view>
      </view>

      <view class="flex h-44rpx items-center justify-center">
        <view class="sk-bar w-176rpx h-32rpx rounded-6rpx" />
      </view>
    </view>

    <!-- 评论区：标题 + 条数、表单（昵称/邮箱、网址、正文、提交）、评论列表 -->
    <view
      v-else-if="type === 'comments'"
      class="space-y-20rpx"
    >
      <view class="flex items-center gap-8rpx">
        <view class="sk-bar w-96rpx h-36rpx m-0 rounded-6rpx" />
        <view class="sk-bar flex-shrink-0 w-36rpx h-24rpx rounded-pill" />
      </view>
      <view class="space-y-20rpx">
        <view class="flex gap-16rpx">
          <view class="sk-bar flex-1 min-w-0 h-72rpx rounded-sm" />
          <view class="sk-bar flex-1 min-w-0 h-72rpx rounded-sm" />
        </view>
        <view class="sk-bar w-full h-72rpx rounded-sm" />
        <view class="sk-bar h-180rpx rounded-sm" />
        <view class="sk-bar w-full h-72rpx rounded-pill" />
      </view>
      <view>
        <view
          v-for="n in rows"
          :key="n"
          class="flex gap-20rpx py-20rpx"
        >
          <view class="sk-bar flex-shrink-0 w-64rpx h-64rpx rounded-full" />
          <view class="flex-1 min-w-0">
            <view class="flex h-34rpx items-center mb-12rpx">
              <view class="sk-bar w-p20 h-28rpx rounded-6rpx" />
              <view class="sk-bar w-p14 h-22rpx ml-auto rounded-6rpx" />
            </view>
            <view class="flex h-48rpx items-center">
              <view
                class="sk-bar h-28rpx rounded-6rpx"
                :class="n % 2 === 0 ? 'w-p65' : 'w-p90'"
              />
            </view>
            <view class="flex h-48rpx items-center">
              <view
                class="sk-bar h-28rpx rounded-6rpx"
                :class="n % 2 === 0 ? 'w-p40' : 'w-p60'"
              />
            </view>
          </view>
        </view>
      </view>
    </view>

    <!-- 仅评论列表（标题与表单已是真实元素，列表首次加载或提交后刷新时占位） -->
    <view v-else>
      <view
        v-for="n in rows"
        :key="n"
        class="flex gap-20rpx py-20rpx"
      >
        <view class="sk-bar flex-shrink-0 w-64rpx h-64rpx rounded-full" />
        <view class="flex-1 min-w-0">
          <view class="flex h-34rpx items-center mb-12rpx">
            <view class="sk-bar w-p20 h-28rpx rounded-6rpx" />
            <view class="sk-bar w-p14 h-22rpx ml-auto rounded-6rpx" />
          </view>
          <view class="flex h-48rpx items-center">
            <view
              class="sk-bar h-28rpx rounded-6rpx"
              :class="n % 2 === 0 ? 'w-p65' : 'w-p90'"
            />
          </view>
          <view class="flex h-48rpx items-center">
            <view
              class="sk-bar h-28rpx rounded-6rpx"
              :class="n % 2 === 0 ? 'w-p40' : 'w-p60'"
            />
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
