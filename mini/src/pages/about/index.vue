<script setup lang="ts">
import { blogInfo, contactInfo, copyright, techStack } from '@/data/about'
import type { AboutInfo } from '@/types/about'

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
  <view class="page">
    <!-- 标题 -->
    <view class="title-bar">
      <view class="title-bar__main">
        <text class="title-bar__text">
          关于
        </text>
        <view class="title-bar__accent" />
      </view>
    </view>

    <!-- 博客信息 -->
    <view class="section">
      <view class="section__head">
        <text class="section__name">
          博客信息
        </text>
      </view>
      <view class="card">
        <view
          v-for="(item, i) in blogInfo"
          :key="item.label"
          class="row"
          :class="{ 'row--clickable': item.action === 'copy', 'row--last': i === blogInfo.length - 1 }"
          :hover-class="item.action === 'copy' ? 'row--press' : ''"
          :hover-stay-time="80"
          @tap="onItem(item)"
        >
          <view class="row__icon">
            <wd-icon
              class-prefix="ri"
              :name="item.icon"
              custom-class="row__icon-glyph"
            />
          </view>
          <text class="row__label">
            {{ item.label }}
          </text>
          <text class="row__value">
            {{ item.value }}
          </text>
          <view
            v-if="item.action === 'copy'"
            class="row__chevron"
          >
            <wd-icon
              class-prefix="ri"
              name="arrow-right-s-line"
              custom-class="row__chevron-icon"
            />
          </view>
        </view>
      </view>
    </view>

    <!-- 联系方式 -->
    <view class="section">
      <view class="section__head">
        <text class="section__name">
          联系方式
        </text>
      </view>
      <view class="card">
        <view
          v-for="item in contactInfo"
          :key="item.label"
          class="row row--last row--clickable"
          hover-class="row--press"
          :hover-stay-time="80"
          @tap="onItem(item)"
        >
          <view class="row__icon">
            <wd-icon
              class-prefix="ri"
              :name="item.icon"
              custom-class="row__icon-glyph"
            />
          </view>
          <text class="row__label">
            {{ item.label }}
          </text>
          <text class="row__value">
            {{ item.value }}
          </text>
          <view class="row__chevron">
            <wd-icon
              class-prefix="ri"
              name="arrow-right-s-line"
              custom-class="row__chevron-icon"
            />
          </view>
        </view>
      </view>
    </view>

    <!-- 技术栈 -->
    <view class="section">
      <view class="section__head">
        <text class="section__name">
          技术栈
        </text>
      </view>
      <view class="card tech">
        <view class="tech__chips">
          <view
            v-for="t in techStack"
            :key="t.name"
            class="tech__chip"
          >
            <image
              class="tech__logo"
              :src="t.logo"
              mode="aspectFit"
            />
            {{ t.name }}
          </view>
        </view>
      </view>
    </view>

    <!-- 版权 -->
    <view class="footer">
      <text class="footer__text">
        {{ copyright }}
      </text>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.page {
  min-height: 100vh;
  background: var(--bg);
}

/* ===== 标题 ===== */
.title-bar {
  padding: 40rpx 24rpx 8rpx;
}

.title-bar__text {
  font-size: var(--fs-display);
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink);
}

/* ===== 通用 section ===== */
.section {
  padding: 40rpx 24rpx 0;
}

.section__head {
  margin-bottom: 24rpx;
}

.section__name {
  font-size: var(--fs-xl);
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink);
}

/* ===== 信息卡片 / 行 ===== */
.card {
  background: var(--card);
  border: 1rpx solid var(--border);
  border-radius: var(--r-lg);
  overflow: hidden;
}

.row {
  display: flex;
  align-items: center;
  padding: 26rpx 28rpx;
  transition: background-color 0.15s ease;
}

.row:not(.row--last) {
  border-bottom: 1rpx solid var(--line);
}

.row--press {
  background: var(--line);
}

.row__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56rpx;
  height: 56rpx;
  color: var(--brand);
  flex-shrink: 0;
}

/* wd-icon 在 mp-weixin 下 virtualHost 会丢弃 size 行内样式，字号走 custom-class + :deep */
:deep(.row__icon-glyph) {
  font-size: var(--fs-lg);
}

.row__label {
  font-size: var(--fs-md);
  color: var(--muted);
}

.row__value {
  flex: 1;
  margin-left: 16rpx;
  font-size: var(--fs-md);
  font-weight: 500;
  color: var(--ink);
  text-align: right;
}

.row__chevron {
  margin-left: 12rpx;
  color: var(--muted);
  flex-shrink: 0;
}

:deep(.row__chevron-icon) {
  font-size: var(--fs-md);
}

/* ===== 技术栈 ===== */
.tech {
  padding: 28rpx 28rpx 32rpx;
}

.tech__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 16rpx;
}

.tech__chip {
  display: flex;
  align-items: center;
  gap: 10rpx;
  padding: 10rpx 22rpx;
  border-radius: var(--r-sm);
  background: var(--line);
  font-size: var(--fs-sm);
  color: var(--ink);
}

.tech__logo {
  width: 30rpx;
  height: 30rpx;
  flex-shrink: 0;
}

/* ===== 版权 ===== */
.footer {
  padding: 56rpx 24rpx 32rpx;
  text-align: center;
}

.footer__text {
  font-size: var(--fs-xs);
  letter-spacing: 0.08em;
  color: var(--muted);
}
</style>
