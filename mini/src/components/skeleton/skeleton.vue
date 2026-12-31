<script setup lang="ts">
// 骨架屏：type 对应各页面的真实版式，rows 对应生产环境的典型条数，尺寸尽量对齐真实元素，减少加载完成后的布局偏移
// 更新日志每个骨架月份的各条日志包含的变更条数
const LOG_ENTRIES = [5, 4]

withDefaults(defineProps<{
  type?: 'grid' | 'list' | 'chips' | 'travel' | 'avatars' | 'timeline' | 'logs' | 'detail' | 'comments' | 'comment-list'
  rows?: number
}>(), { type: 'list', rows: 3 })
</script>

<template>
  <view class="sk">
    <!-- 双列封面卡（首页 / 图片分类） -->
    <view
      v-if="type === 'grid'"
      class="sk__grid"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="sk__grid-card"
      >
        <view class="sk__block sk__grid-cover" />
        <view class="sk__grid-body">
          <view class="sk__line" />
          <view class="sk__line sk__line--70" />
          <view class="sk__meta">
            <view class="sk__pill" />
            <view class="sk__line sk__line--25" />
          </view>
        </view>
      </view>
    </view>

    <!-- 带方形封面的横向卡片（分类） -->
    <view
      v-else-if="type === 'list'"
      class="sk__list"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="sk__card sk__list-item"
      >
        <view class="sk__block sk__mark" />
        <view class="sk__col">
          <view class="sk__list-head">
            <view class="sk__line sk__line--title" />
            <view class="sk__line sk__line--count" />
          </view>
          <view class="sk__line sk__line--desc" />
        </view>
      </view>
    </view>

    <!-- 足迹：卡片头 + 关联文章行 -->
    <view
      v-else-if="type === 'travel'"
      class="sk__list"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="sk__card sk__list-item sk__travel"
      >
        <view class="sk__travel-head">
          <view class="sk__block sk__mark" />
          <view class="sk__col">
            <view class="sk__line sk__line--title" />
            <view class="sk__line sk__line--desc" />
          </view>
        </view>
        <view class="sk__travel-contents">
          <view
            v-for="m in 2"
            :key="m"
            class="sk__travel-row"
          >
            <view class="sk__block sk__travel-icon" />
            <view class="sk__line sk__line--60" />
          </view>
        </view>
      </view>
    </view>

    <!-- 入口小按钮（分类页底部） -->
    <view
      v-else-if="type === 'chips'"
      class="sk__chips"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="sk__chip"
      >
        <view class="sk__block sk__chip-icon" />
        <view class="sk__line sk__chip-line" />
      </view>
    </view>

    <!-- 友链：两列头像 + 名称 + 域名 -->
    <view
      v-else-if="type === 'avatars'"
      class="sk__avatars"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="sk__avatar-item"
      >
        <view class="sk__block sk__avatar" />
        <view class="sk__line sk__avatar-name" />
        <view class="sk__line sk__avatar-url" />
      </view>
    </view>

    <!-- 归档：月份标题 + 卡片内日期行 -->
    <view
      v-else-if="type === 'timeline'"
      class="sk__timeline"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="sk__group"
      >
        <view class="sk__line sk__line--head" />
        <view class="sk__card sk__group-card">
          <view
            v-for="m in 3"
            :key="m"
            class="sk__archive-row"
          >
            <view class="sk__line sk__archive-day" />
            <view class="sk__line sk__archive-title" />
          </view>
        </view>
      </view>
    </view>

    <!-- 更新日志：月份标题 + 条数；每月多条日志，每条日志多条变更（日期 + 标签 + 文本） -->
    <view
      v-else-if="type === 'logs'"
      class="sk__timeline"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="sk__month"
      >
        <view class="sk__month-head">
          <view class="sk__line sk__month-title" />
          <view class="sk__block sk__month-count" />
        </view>
        <view class="sk__month-body">
          <view
            v-for="(count, li) in LOG_ENTRIES"
            :key="li"
            class="sk__log"
            :class="{ 'sk__log--last': li === LOG_ENTRIES.length - 1 }"
          >
            <view class="sk__line sk__log-day" />
            <view class="sk__changes">
              <view
                v-for="e in count"
                :key="e"
                class="sk__change"
              >
                <view class="sk__block sk__log-tag" />
                <view class="sk__change-text">
                  <view class="sk__line sk__change-line" />
                  <view
                    v-if="e % 2 === 0"
                    class="sk__line sk__change-line sk__change-line--sub"
                  />
                </view>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>

    <!-- 文章详情：封面 + 标题 + 段落 -->
    <view
      v-else-if="type === 'detail'"
      class="sk__detail"
    >
      <view class="sk__block sk__detail-cover" />
      <view class="sk__line sk__line--lg sk__line--90" />
      <view class="sk__line sk__line--lg sk__line--60" />
      <view class="sk__line sk__line--30" />
      <view class="sk__hr" />
      <view
        v-for="n in rows"
        :key="n"
        class="sk__para"
      >
        <view class="sk__line" />
        <view class="sk__line sk__line--80" />
      </view>
    </view>

    <!-- 评论区：标题 + 条数、表单（昵称/邮箱、网址、正文、提交）、评论列表 -->
    <view
      v-else-if="type === 'comments'"
      class="sk__comments"
    >
      <view class="sk__comments-head">
        <view class="sk__line sk__comments-title" />
        <view class="sk__block sk__comments-count" />
      </view>
      <view class="sk__form">
        <view class="sk__form-row">
          <view class="sk__block sk__form-input" />
          <view class="sk__block sk__form-input" />
        </view>
        <view class="sk__block sk__form-input sk__form-input--block" />
        <view class="sk__block sk__form-textarea" />
        <view class="sk__block sk__form-btn" />
      </view>
      <view
        v-for="n in rows"
        :key="n"
        class="sk__comment"
        :class="{ 'sk__comment--short': n % 2 === 0 }"
      >
        <view class="sk__block sk__comment-avatar" />
        <view class="sk__col">
          <view class="sk__comment-head">
            <view class="sk__line sk__comment-name" />
            <view class="sk__line sk__comment-time" />
          </view>
          <view class="sk__line sk__comment-line" />
          <view class="sk__line sk__comment-line sk__comment-line--sub" />
          <view class="sk__line sk__comment-action" />
        </view>
      </view>
    </view>

    <!-- 仅评论列表（标题与表单已是真实元素，列表首次加载或提交后刷新时占位） -->
    <view
      v-else
      class="sk__comments"
    >
      <view
        v-for="n in rows"
        :key="n"
        class="sk__comment"
        :class="{ 'sk__comment--short': n % 2 === 0 }"
      >
        <view class="sk__block sk__comment-avatar" />
        <view class="sk__col">
          <view class="sk__comment-head">
            <view class="sk__line sk__comment-name" />
            <view class="sk__line sk__comment-time" />
          </view>
          <view class="sk__line sk__comment-line" />
          <view class="sk__line sk__comment-line sk__comment-line--sub" />
          <view class="sk__line sk__comment-action" />
        </view>
      </view>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.sk {
  width: 100%;
}

.sk__block,
.sk__line,
.sk__pill {
  background: var(--line);
  animation: sk-pulse 1.4s ease-in-out infinite;
}

.sk__line {
  height: 24rpx;
  margin-bottom: 16rpx;
  border-radius: 6rpx;

  &--lg { height: 32rpx; }
  &--25 { width: 25%; margin: 0; }
  &--30 { width: 30%; }
  &--60 { width: 60%; }
  &--70 { width: 70%; }
  &--80 { width: 80%; }
  &--90 { width: 90%; }
}

.sk__pill {
  flex-shrink: 0;
  width: 72rpx;
  height: 32rpx;
  border-radius: var(--r-pill);
}

.sk__card {
  margin-bottom: 24rpx;
  padding: 28rpx;
  border: 1rpx solid var(--border);
  border-radius: var(--r-lg);
  background: var(--card);
}

.sk__col {
  flex: 1;
  min-width: 0;
}

/* ===== grid ===== */
.sk__grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 20rpx;
}

.sk__grid-card {
  overflow: hidden;
  border: 1rpx solid var(--border);
  border-radius: var(--r-lg);
  background: var(--card);
}

.sk__grid-cover {
  height: 200rpx;
}

.sk__grid-body {
  padding: 20rpx 22rpx 24rpx;
}

.sk__meta {
  display: flex;
  align-items: center;
  gap: 10rpx;
  margin-top: 14rpx;
}

/* ===== list / travel ===== */
.sk__list-item {
  display: flex;
  align-items: center;
}

.sk__mark {
  flex-shrink: 0;
  width: 104rpx;
  height: 104rpx;
  margin-right: 24rpx;
  border-radius: var(--r-lg);
}

.sk__list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sk__line--title {
  width: 128rpx;
  height: 32rpx;
  margin-bottom: 0;
}

.sk__line--count {
  width: 72rpx;
  height: 22rpx;
  margin: 0 0 0 16rpx;
}

.sk__line--desc {
  width: 70%;
  height: 24rpx;
  margin: 12rpx 0 0;
}

.sk__travel {
  display: block;
}

.sk__travel-head {
  display: flex;
  align-items: center;
}

.sk__travel-contents {
  margin-top: 20rpx;
  padding-top: 20rpx;
  border-top: 1rpx solid var(--line);
}

.sk__travel-row {
  display: flex;
  align-items: center;
  padding: 16rpx 0;

  .sk__line {
    margin: 0;
  }
}

.sk__travel-icon {
  flex-shrink: 0;
  width: 30rpx;
  height: 30rpx;
  margin-right: 12rpx;
  border-radius: 50%;
}

/* ===== chips ===== */
.sk__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 20rpx;
}

.sk__chip {
  display: flex;
  align-items: center;
  gap: 12rpx;
  padding: 20rpx 28rpx;
  border: 1rpx solid var(--border);
  border-radius: var(--r-pill);
  background: var(--card);
}

.sk__chip-icon {
  flex-shrink: 0;
  width: 32rpx;
  height: 32rpx;
  border-radius: 50%;
}

.sk__chip-line {
  width: 54rpx;
  height: 24rpx;
  margin: 0;
}

.sk__chip:last-child .sk__chip-line {
  width: 108rpx;
}

/* ===== avatars ===== */
.sk__avatars {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-around;
}

.sk__avatar-item {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 40%;
  padding: 8rpx;
}

.sk__avatar {
  width: 88rpx;
  height: 88rpx;
  border-radius: 50%;
}

.sk__avatar-name {
  width: 56%;
  height: 28rpx;
  margin: 16rpx 0 0;
}

.sk__avatar-url {
  width: 70%;
  height: 22rpx;
  margin: 6rpx 0 0;
}

/* ===== timeline（归档）/ logs（更新日志） ===== */
.sk__group {
  margin-bottom: 36rpx;
}

.sk__line--head {
  width: 30%;
  height: 34rpx;
  margin: 0 8rpx 20rpx;
}

.sk__group-card {
  padding: 0 28rpx 0 24rpx;
}

.sk__archive-row {
  display: flex;
  align-items: center;
  padding: 28rpx 0;

  &:not(:last-child) {
    border-bottom: 1rpx solid var(--line);
  }
}

.sk__archive-day {
  flex-shrink: 0;
  width: 72rpx;
  height: 38rpx;
  margin: 0 22rpx 0 0;
}

.sk__archive-title {
  width: 60%;
  height: 30rpx;
  margin: 0;
}

.sk__month {
  margin-bottom: 36rpx;
}

.sk__month-head {
  display: flex;
  align-items: center;
  padding: 0 8rpx 20rpx;
}

.sk__month-title {
  width: 30%;
  height: 34rpx;
  margin: 0;
}

.sk__month-count {
  flex-shrink: 0;
  width: 56rpx;
  height: 22rpx;
  margin-left: auto;
  border-radius: var(--r-pill);
}

.sk__month-body {
  padding: 0 8rpx;
}

.sk__log {
  display: flex;
  align-items: flex-start;
  padding: 20rpx 8rpx 20rpx 0;
}

.sk__log:not(.sk__log--last) {
  border-bottom: 1rpx solid var(--line);
}

.sk__log-day {
  flex-shrink: 0;
  width: 88rpx;
  height: 30rpx;
  margin: 4rpx 22rpx 0 0;
}

.sk__changes {
  flex: 1;
  min-width: 0;
}

.sk__change {
  display: flex;
  align-items: flex-start;
  gap: 16rpx;
}

.sk__change:not(:last-child) {
  margin-bottom: 18rpx;
}

.sk__log-tag {
  flex-shrink: 0;
  width: 72rpx;
  height: 40rpx;
  border-radius: var(--r-sm);
}

.sk__change-text {
  flex: 1;
  min-width: 0;
}

.sk__change-line {
  height: 28rpx;
  margin: 6rpx 0 0;

  &:nth-child(4n+2) {
    width: 65%;
  }

  &:nth-child(4n+3) {
    width: 85%;
  }

  &:nth-child(4n+4) {
    width: 50%;
  }
}

.sk__change-line.sk__change-line--sub {
  width: 70%;
  margin-top: 10rpx;
}

/* ===== detail ===== */
.sk__detail-cover {
  height: 320rpx;
  margin-bottom: 28rpx;
  border-radius: var(--r-md);
}

.sk__hr {
  height: 1rpx;
  margin: 40rpx 0;
  background: var(--line);
}

.sk__para {
  margin-bottom: 24rpx;
}

/* ===== comments ===== */
.sk__comments-head {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-bottom: 12rpx;
}

.sk__comments-title {
  width: 96rpx;
  height: 34rpx;
  margin: 0;
}

.sk__comments-count {
  flex-shrink: 0;
  width: 36rpx;
  height: 22rpx;
  border-radius: var(--r-pill);
}

.sk__form {
  margin-top: 24rpx;
}

.sk__form-row {
  display: flex;
  gap: 16rpx;
  margin-bottom: 16rpx;
}

.sk__form-input {
  flex: 1;
  min-width: 0;
  height: 72rpx;
  border-radius: var(--r-sm);
}

.sk__form-input--block {
  width: 100%;
  margin-bottom: 16rpx;
}

.sk__form-textarea {
  height: 180rpx;
  border-radius: var(--r-sm);
}

.sk__form-btn {
  width: 100%;
  height: 72rpx;
  margin-top: 20rpx;
  border-radius: var(--r-pill);
}

.sk__comment {
  display: flex;
  gap: 20rpx;
  padding: 20rpx 0;
}

.sk__comment-avatar {
  flex-shrink: 0;
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
}

.sk__comment-head {
  display: flex;
  align-items: center;
  margin-bottom: 12rpx;
}

.sk__comment-name {
  width: 20%;
  height: 28rpx;
  margin: 0;
}

.sk__comment-time {
  width: 14%;
  height: 22rpx;
  margin: 0 0 0 auto;
}

.sk__comment-line {
  width: 90%;
  height: 28rpx;
  margin: 0 0 10rpx;
}

.sk__comment-line.sk__comment-line--sub {
  width: 60%;
}

.sk__comment--short .sk__comment-line {
  width: 65%;
}

.sk__comment--short .sk__comment-line--sub {
  width: 40%;
}

.sk__comment-action {
  width: 56rpx;
  height: 22rpx;
  margin: 4rpx 0 0;
}

@keyframes sk-pulse {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.5;
  }
}
</style>
