<script setup lang="ts">
import { onHide, onLaunch, onShow } from '@dcloudio/uni-app'

onLaunch(() => {
  // 小程序启动
})
onShow(() => {
  // 切入前台
})
onHide(() => {
  // 切入后台
})
</script>

<style lang="scss">
/* Remix Icon 子集（base64 内联，供 wd-icon class-prefix="ri" 使用）。
   小程序真机不能用相对路径加载本地字体，故内联；新增图标改 scripts/subset-font.py 的 ICONS 后重跑。 */
@import '@/static/icon/remixicon-subset.css';

/* 全局样式：每个页面公共 css */
page {
  /* wot-design-uni 主题色覆盖 */
  --wot-color-theme: #1677ff;

  /* 设计 token（浅色，对齐 antd 默认视觉） */
  --bg: #ffffff; /* 纯白页面底，卡片靠阴影分隔 */
  --ink: rgb(0 0 0 / 88%); /* 正文 */
  --ink-2: rgb(0 0 0 / 65%); /* 次级正文 */
  --muted: rgb(0 0 0 / 45%); /* 辅助文字 */
  --line: #f0f0f0; /* 分割线 / 封面占位底 */
  --border: #f0f0f0; /* 卡片浅色边框（卡片不投影，靠边框分隔） */
  --brand: #1677ff; /* 主色 */
  --brand-2: #0958d9; /* 主色深阶（行内代码 / 渐变终点） */
  --brand-soft: rgb(22 119 255 / 10%); /* 主色浅底（标签 / 选中态） */
  --card: #ffffff;
  --danger: #ff4d4f; /* 错误文字 */
  --code-bg: #0f172a; /* 代码块深底 */
  --code-ink: #e2e8f0; /* 代码块浅字 */

  /* 圆角阶梯：小=按钮/输入框/标签，中=列表项，大=卡片 */
  --r-sm: 12rpx;
  --r-md: 16rpx;
  --r-lg: 28rpx;
  --r-pill: 999rpx;

  /* 阴影默认关闭：卡片风格为浅色边框，不用投影 */
  --shadow-1: none;
  --shadow-2: none;

  /* 字号阶梯（rpx） */
  --fs-xs: 22rpx;
  --fs-sm: 24rpx;
  --fs-base: 26rpx;
  --fs-md: 28rpx;
  --fs-lg: 32rpx;
  --fs-xl: 36rpx;
  --fs-2xl: 44rpx;
  --fs-display: 56rpx;

  /* 间距阶梯（rpx） */
  --sp-xs: 12rpx;
  --sp-sm: 16rpx;
  --sp-md: 24rpx;
  --sp-lg: 32rpx;
  --sp-xl: 48rpx;
  /* 系统等宽字体优先，JetBrains Mono 仅补齐 Nerd 图标字形。 */
  --code-font-family: 'SFMono-Regular', Consolas, Menlo, 'JetBrainsMono', monospace;

  background-color: var(--bg);
  color: var(--ink);
}

/* 宽屏/平板适配：给各页面根容器限宽居中。
   用逻辑 px（非 rpx，避免 rpx 在宽屏随屏幕等比放大）做上限——只有当屏幕逻辑宽 >750px 时
   max-width 才生效，手机（<750）保持全宽不受影响；宽屏时内容收敛到合理阅读宽并居中、两侧留白，
   避免 rpx 放大后内容铺满整屏、行幅/列幅过宽。 */
.page {
  width: 100%;
  max-width: 750px;
  margin: 0 auto;
}

/* 列表页大标题：文字 + 主色短下划线（对齐 antd 标题装饰） */
.title-bar__main {
  display: flex;
  flex-direction: column;
}

.title-bar__accent {
  width: 56rpx;
  height: 6rpx;
  margin-top: 12rpx;
  border-radius: 3rpx;
  background: var(--brand);
}

/* 暗色模式：跟随系统。仅覆盖设计 token，走 var() 的表面色自动适配。 */
@media (prefers-color-scheme: dark) {
  page {
    --bg: #141414; /* 深页面底 */
    --ink: rgb(255 255 255 / 85%); /* 浅正文 */
    --ink-2: rgb(255 255 255 / 65%);
    --muted: rgb(255 255 255 / 45%); /* 次要文字 */
    --line: #303030; /* 分割线 / 封面占位底 */
    --border: #303030; /* 卡片浅色边框（暗色） */
    --brand: #4096ff; /* 主色（暗底提亮） */
    --brand-2: #1677ff;
    --card: #1f1f1f; /* 卡片，略高于页面底 */
    --brand-soft: rgb(22 119 255 / 25%);
    --danger: #ff7875;
    --code-bg: #05070b; /* 代码块比页面底更深，保留层次 */

    --code-ink: #e2e8f0;
  }
}
</style>
