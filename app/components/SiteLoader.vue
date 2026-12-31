<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

import type { SiteLoaderProps } from "~/types/components/site-loader";

/**
 * 首屏加载器：全屏 Canvas 像素瓦片 + 中央空心 IMQI1 字标，一道斜向光带自左向右反复扫过，带内字标变实。
 *
 * `ready` 后字标整体变实、光带停住，瓦片自上而下、带横向波浪与随机错落地逐格缩没，露出底层页面。
 * 每格阈值 = 行位 × 0.52 + 列位 × 0.16 + 随机 × 0.32，同一时间线上顶部先消失、底部后消失，
 * 右侧略晚于左侧，同一行内先后错开。
 *
 * 配色交接：加载期字标用红色（呼应首页 QI1 红），就绪后瓦片闪光转站点蓝，与底层蓝色主题的页面自然衔接。
 */
const props = withDefaults(defineProps<SiteLoaderProps>(), {
  ready: false,
  reduced: false,
});

const emit = defineEmits<{
  /** done=像素瓦片揭示播完；skip=点击 / Esc 跳过 */
  (e: "done" | "skip"): void;
}>();

/** 揭示阶段：canvas 开始逐格缩没 */
const revealing = ref(false);
/** 揭示完全结束 */
const revealed = ref(false);

const canvasRef = ref<HTMLCanvasElement | null>(null);
const doneEmitted = ref(false);

/** 就绪后延迟揭示的定时器 */
let doneTimer: ReturnType<typeof setTimeout> | null = null;
function finish() {
  if (doneEmitted.value) return;
  doneEmitted.value = true;
  emit("done");
}

function skip() {
  if (revealed.value) return;
  revealed.value = true;
  revealing.value = false;
  finish();
}

/* ── Canvas 像素瓦片：揭示时按「行主导 + 列波浪 + 随机」阈值逐格缩没 ── */
// 时间轴是归一化的 0..1.25（阈值分布在 0..1）；闪烁/收缩窗口也用同一单位
const SWEEP_MS = 1150;
const FLASH_UNIT = 0.075;
const SHRINK_UNIT = 0.11;
const REVEAL_MS = 1450;

let canvasRaf = 0;
let revealStart = 0;
let revealTimer: ReturnType<typeof setTimeout> | null = null;
let resizeObserver: ResizeObserver | null = null;
let resizeRaf = 0;
let grid: {
  ctx: CanvasRenderingContext2D;
  cell: number;
  width: number;
  height: number;
  xs: Float32Array;
  ys: Float32Array;
  thresholds: Float32Array;
  flashAccent: Uint8Array;
  bg: string;
  ink: string;
  accent: string;
} | null = null;

function readCssVar(style: CSSStyleDeclaration, name: string, fallback: string) {
  const value = style.getPropertyValue(name).trim();
  return value || fallback;
}

function drawTiles(time: number) {
  const g = grid;
  if (!g) return;
  const { ctx, width, height, xs, ys, cell, thresholds, flashAccent, bg, ink, accent } = g;

  ctx.clearRect(0, 0, width, height);
  for (let i = 0; i < thresholds.length; i += 1) {
    const elapsed = time - thresholds[i]!;
    if (elapsed >= FLASH_UNIT + SHRINK_UNIT) continue;
    const x = xs[i]!;
    const y = ys[i]!;
    if (elapsed < 0) {
      // 未到阈值：用背景色盖住页面
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, cell + 1, cell + 1);
      continue;
    }
    // 越过阈值：先整格亮一下强调色 / 墨色，再向中心收缩消失
    const color = flashAccent[i] ? accent : ink;
    if (elapsed < FLASH_UNIT) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, cell + 1, cell + 1);
      continue;
    }
    const shrink = (elapsed - FLASH_UNIT) / SHRINK_UNIT;
    const inset = cell * 0.42 * shrink;
    ctx.fillStyle = color;
    ctx.fillRect(x + inset, y + inset, cell + 1 - inset * 2, cell + 1 - inset * 2);
  }
}

function buildGrid() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;

  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 瓦片比整屏像素块细一档：约屏宽 / 30，限制 36–64
  const cell = Math.max(36, Math.min(64, Math.round(width / 30)));
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const thresholds = new Float32Array(cols * rows);
  const flashAccent = new Uint8Array(cols * rows);
  const xs = new Float32Array(cols * rows);
  const ys = new Float32Array(cols * rows);
  // 本次揭示的固定种子：同一轮内阈值稳定，不随帧闪烁
  const seed = (Math.random() * 0xffffffff) >>> 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c;
      xs[i] = c * cell;
      ys[i] = r * cell;
      const rowBias = (r + 0.5) / rows;
      const colBias = (c + 0.5) / cols;
      // 行列的整数哈希：承担每格独立的随机量
      let h = (Math.imul(r + 1, 73856093) ^ Math.imul(c + 1, 19349663) ^ seed) >>> 0;
      h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
      const rand = ((h ^ (h >>> 13)) >>> 0) / 4294967296;
      thresholds[i] = rowBias * 0.52 + colBias * 0.16 + rand * 0.32;
      // 约两成瓦片闪品牌红，其余闪墨色
      flashAccent[i] = rand < 0.22 ? 1 : 0;
    }
  }

  const computedStyle = getComputedStyle(canvas);
  const bg = readCssVar(computedStyle, "--loader-bg", "#ffffff");
  const ink = readCssVar(computedStyle, "--loader-ink", "#0f172a");
  const accent = readCssVar(computedStyle, "--loader-blue", "#2563eb");

  grid = { ctx, cell, width, height, xs, ys, thresholds, flashAccent, bg, ink, accent };
}

function syncViewportSize() {
  resizeRaf = 0;
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  if (grid && grid.width === width && grid.height === height) return;
  buildGrid();
  if (grid && revealing.value && !revealed.value) drawTiles(0);
}

function unlockScroll() {
  document.documentElement.classList.remove("site-loader-active");
}

function startReveal() {
  if (revealing.value || revealed.value) return;
  revealing.value = true;
  revealStart = performance.now();
  // 遮罩自此刻透明且不再拦截指针，瓦片只是视觉残留，滚动锁随揭示一并解除
  unlockScroll();

  const prefersReduced = props.reduced || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced) {
    revealed.value = true;
    revealing.value = false;
    finish();
    return;
  }

  revealTimer = setTimeout(() => {
    revealed.value = true;
    revealing.value = false;
    finish();
  }, REVEAL_MS);

  const tick = (now: number) => {
    if (revealed.value) return;
    const t = Math.max(0, Math.min(1, (now - revealStart) / SWEEP_MS));
    // easeInOutCubic：起步慢、中段快、收尾慢，与单调 easeOut 的节奏明显不同
    const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    drawTiles(eased * 1.25);
    if (t < 1) canvasRaf = requestAnimationFrame(tick);
    else canvasRaf = 0;
  };
  canvasRaf = requestAnimationFrame(tick);
  drawTiles(0);
}

onMounted(() => {
  document.documentElement.classList.add("site-loader-active");
  buildGrid();

  resizeObserver = new ResizeObserver(() => {
    // documentElement 尺寸会随内容高度变化（字体换行、图片撑开），合并到下一帧并只在视口宽高真变时重建
    if (!resizeRaf) resizeRaf = requestAnimationFrame(syncViewportSize);
  });
  resizeObserver.observe(document.documentElement);

  // 目标进度：ready 时 100，否则停在 68% 左右（虚拟进度，由页面加载事件驱动到 100）
});

// ready → 字标整体变实并停住光带；稍候启动揭示
watch(
  () => props.ready,
  isReady => {
    if (!isReady || revealing.value || revealed.value) return;
    // 让变实后的字标停一拍再揭示
    nextTick(() => {
      if (doneTimer) clearTimeout(doneTimer);
      doneTimer = setTimeout(() => startReveal(), props.reduced ? 0 : 320);
    });
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  cancelAnimationFrame(canvasRaf);
  cancelAnimationFrame(resizeRaf);
  if (doneTimer) clearTimeout(doneTimer);
  if (revealTimer) clearTimeout(revealTimer);
  resizeObserver?.disconnect();
  unlockScroll();
});

// 暴露给父级键盘/点击跳过
defineExpose({ skip });
</script>

<template>
  <div
    v-if="!revealed"
    id="first-loading"
    class="loader"
    :class="{ 'loader--done': ready, 'loader--reveal': revealing }"
    aria-busy="true"
    onclick="
      this.style.display = 'none';
      document.documentElement.classList.remove('site-loader-active');
    "
    @click="skip"
  >
    <canvas ref="canvasRef" class="loader__tiles" aria-hidden="true" />

    <div class="loader__copy" aria-hidden="true">
      <!-- 三层同字形叠放：空心描边 / 光带内实心 / 光带中心高光 -->
      <div class="loader__wordmark">
        <span class="loader__hollow"><span>IM</span><span class="loader__accent">QI1</span></span>
        <span class="loader__solid"><span>IM</span><span class="loader__accent">QI1</span></span>
        <span class="loader__sheen"><span>IM</span><span>QI1</span></span>
      </div>

      <p class="loader__label">正在加载</p>
    </div>

    <div class="loader__sr-only" role="status">
      {{ ready ? "页面已就绪" : "页面加载中" }}
    </div>
  </div>
</template>

<style scoped>
.loader {
  --loader-bg: #ffffff;
  --loader-ink: #0f172a;
  --loader-hollow: rgb(15 23 42 / 0.45);
  --loader-red: #dc2626;
  --loader-blue: #2563eb;

  position: fixed;
  inset: 0;
  z-index: 999;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: var(--loader-bg);
  color: var(--loader-ink);
  transition: opacity 0.36s;
}

/* 纸面点阵：与前台点阵纹理同一路子 */
.loader::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background-image: radial-gradient(rgb(15 23 42 / 0.07) 1px, transparent 1px);
  background-size: 22px 22px;
  transition: opacity 0.36s ease;
}

.dark .loader {
  --loader-bg: #020617;
  --loader-ink: #f8fafc;
  --loader-hollow: rgb(248 250 252 / 0.5);
  --loader-red: #ef4444;
  --loader-blue: #60a5fa;
}

.dark .loader::before {
  background-image: radial-gradient(rgb(248 250 252 / 0.07) 1px, transparent 1px);
}

/* 加载期锁滚动只锁 html：body 的 overflow 非 visible 会让它变成滚动容器，页内 sticky 在遮罩期间失去吸附、撤罩时跳位 */
:global(html.site-loader-active) {
  overflow: hidden;
  overscroll-behavior: none;
}

.loader__tiles {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: block;
  width: 100%;
  height: 100%;
}

.loader__copy {
  position: relative;
  z-index: 2;
  display: grid;
  justify-items: center;
  gap: 16px;
  width: clamp(200px, 17vw, 300px);
  transition:
    opacity 0.5s ease-out,
    transform 0.6s cubic-bezier(0.16, 1, 0.3, 1);
}

/* 按内容宽度居中，与下方标签共用同一条中轴线 */
.loader__wordmark {
  position: relative;
  width: max-content;
  font-family: "Noto Serif SC", serif;
  font-size: clamp(44px, 3.8vw, 67px);
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.03em;
  white-space: nowrap;
}

.loader__wordmark > span {
  display: block;
}

.loader__solid,
.loader__sheen {
  position: absolute;
  inset: 0;
}

.loader__accent {
  color: var(--loader-red);
}

/* 空心层：只描边不填充；QI1 用品牌红描边 */
.loader__hollow {
  color: transparent;
  -webkit-text-stroke: 0.022em var(--loader-hollow);
}

.loader__hollow .loader__accent {
  color: transparent;
  -webkit-text-stroke-color: var(--loader-red);
}

/* 实心层与高光层共用一道斜向光带遮罩：遮罩图比字标宽，位移即扫过 */
.loader__solid,
.loader__sheen {
  -webkit-mask-image: linear-gradient(105deg, transparent 0 38%, #000 46% 54%, transparent 62% 100%);
  mask-image: linear-gradient(105deg, transparent 0 38%, #000 46% 54%, transparent 62% 100%);
  -webkit-mask-size: 250% 100%;
  mask-size: 250% 100%;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: 100% 0;
  mask-position: 100% 0;
  animation: loader-sweep 2.4s cubic-bezier(0.45, 0, 0.55, 1) infinite;
}

.loader__solid {
  color: var(--loader-ink);
}

/* 高光层：光带中心更窄的一道亮线 */
.loader__sheen {
  color: #ffffff;
  -webkit-mask-image: linear-gradient(105deg, transparent 0 47%, #000 50%, transparent 53% 100%);
  mask-image: linear-gradient(105deg, transparent 0 47%, #000 50%, transparent 53% 100%);
}

@keyframes loader-sweep {
  from {
    -webkit-mask-position: 100% 0;
    mask-position: 100% 0;
  }
  to {
    -webkit-mask-position: 0% 0;
    mask-position: 0% 0;
  }
}

/* 就绪：字标整体变实、光带停住 */
.loader.loader--done .loader__solid {
  -webkit-mask-image: none;
  mask-image: none;
  animation: none;
}

.loader.loader--done .loader__sheen {
  display: none;
}

.loader__sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.loader--done {
  pointer-events: none;
}

.loader--reveal {
  pointer-events: none;
  background: transparent;
}

.loader--reveal::before {
  opacity: 0;
}

.loader--reveal .loader__copy {
  opacity: 0;
  transform: translateY(10px) scale(0.97);
}

.loader__label {
  margin: 0;
  font-family: "Noto Serif SC", serif;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  letter-spacing: 0.34em;
  text-indent: 0.34em;
  color: rgb(100 116 139 / 0.9);
}

.dark .loader__label {
  color: rgb(148 163 184 / 0.85);
}

@media (prefers-reduced-motion: reduce) {
  .loader,
  .loader__copy {
    transition-duration: 0s;
  }

  .loader__solid,
  .loader__sheen {
    -webkit-mask-image: none;
    mask-image: none;
    animation: none;
  }

  .loader__sheen {
    display: none;
  }
}
</style>
