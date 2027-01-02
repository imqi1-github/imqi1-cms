<script setup lang="ts">
import { onHide, onLaunch, onShow } from '@dcloudio/uni-app'
import { initTheme, refreshTheme } from '@/utils/theme'

onLaunch(() => {
  initTheme()
})
onShow(() => {
  // 后台期间系统主题可能已变化，回前台再读一次
  refreshTheme()
})
onHide(() => {
  // 切入后台
})
</script>

<style lang="scss">
/* 小程序真机不能用相对路径加载本地字体，故 base64 内联；新增图标改 scripts/subset-font.py 的 ICONS 后重跑。 */
@import '@/static/icon/remixicon-subset.css';

/* 全局样式：设计 token 与页面底色，工具类全部走 UnoCSS */
.uni-tabbar-border {
  display: none;
}

page {
  /* wot-design-uni 主题色覆盖 */
  --wot-color-theme: #1677ff;

  /* 设计 token（浅色，对齐 antd 默认视觉） */
  --bg: #ffffff; /* 纯白页面底，卡片靠边框分隔 */
  --ink: rgb(0 0 0 / 88%); /* 正文 */
  --ink-2: rgb(0 0 0 / 65%); /* 次级正文 */
  --muted: rgb(0 0 0 / 45%); /* 辅助文字 */
  --line: #f0f0f0; /* 分割线 / 封面占位底 */
  --border: #e9e9e9; /* 卡片 / 控件边框 */
  --brand: #1677ff; /* 主色 */
  --brand-2: #0958d9; /* 主色深阶（行内代码 / 渐变终点） */
  --brand-soft: rgb(22 119 255 / 10%); /* 主色浅底（标签 / 选中态） */
  --danger: #ff4d4f; /* 错误文字 / 点赞红 */
  --danger-2: #d9363e;
  --danger-soft: rgb(255 77 79 / 10%);

  /* 圆角阶梯：小=按钮/输入框/标签，中=列表项，大=卡片 */
  --r-sm: 12rpx;
  --r-md: 16rpx;
  --r-lg: 28rpx;
  --r-pill: 999rpx;

  /* 字号阶梯（rpx） */
  --fs-xs: 22rpx;
  --fs-sm: 24rpx;
  --fs-base: 26rpx;
  --fs-md: 28rpx;
  --fs-lg: 32rpx;
  --fs-xl: 36rpx;
  --fs-2xl: 44rpx;
  --fs-display: 56rpx;

  /* 代码块配色（Island Light） */
  --code-border: #e5e7eb;
  --code-bar: #f9fafb;
  --code-lang: #6b7280;
  --code-file: #8c8c8c;
  --tok-plain: #080808;
  --tok-keyword: #0033b3;
  --tok-string: #067d17;
  --tok-comment: #8c8c8c;
  --tok-number: #1750eb;
  --tok-function: #00627a;
  --tok-punctuation: #080808;

  /* 系统等宽字体优先，JetBrains Mono 仅补齐 Nerd 图标字形。 */
  --code-font-family: 'SFMono-Regular', Consolas, Menlo, 'JetBrainsMono', monospace;

  color: var(--ink);
}

/* 暗色模式：跟随系统。WXSS 媒体查询在切换主题后不会实时重绘，改由页面根节点 class 切换 token。 */
.theme-dark {
  --bg: #141414; /* 深页面底 */
  --ink: rgb(255 255 255 / 85%); /* 浅正文 */
  --ink-2: rgb(255 255 255 / 65%);
  --muted: rgb(255 255 255 / 45%); /* 次要文字 */
  --line: #303030; /* 分割线 / 封面占位底 */
  --border: #3d3d3d; /* 卡片 / 控件边框（暗色） */
  --brand: #4096ff; /* 主色（暗底提亮） */
  --brand-2: #1677ff;
  --brand-soft: rgb(22 119 255 / 25%);
  --danger: #ff7875;
  --danger-2: #ff4d4f;
  --danger-soft: rgb(255 120 122 / 20%);

  /* 代码块配色（Island Dark） */
  --code-border: #374151;
  --code-bar: #202124;
  --code-lang: #8c8c8c;
  --code-file: #7a7e85;
  --tok-plain: #bcbec4;
  --tok-keyword: #cf8e6d;
  --tok-string: #6aab73;
  --tok-comment: #7a7e85;
  --tok-number: #2aacb8;
  --tok-function: #56a8f5;
  --tok-punctuation: #bcbec4;

  color: var(--ink);
}
</style>
