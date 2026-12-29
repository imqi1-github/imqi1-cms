<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";

import type { SiteLoaderProps } from "~/types/components/site-loader";

/**
 * 首屏加载器：全屏 Canvas 像素瓦片 + 中央 IMQI1 字标进度 + 红色进度条。
 *
 * 进度 0→100% → `ready` 后瓦片自上而下、带横向波浪与随机错落地逐格缩没，
 * 露出底层页面。每格阈值 = 行位 × 0.52 + 列位 × 0.16 + 随机 × 0.32，
 * 同一时间线上顶部先消失、底部后消失，右侧略晚于左侧，同一行内先后错开。
 *
 * 配色交接：加载期用红色（呼应首页 QI1 红），就绪后红色逐帧过渡为站点蓝，
 * 瓦片闪光与字标填充随之由红转蓝，与底层蓝色主题的页面自然衔接。
 */
const props = withDefaults(defineProps<SiteLoaderProps>(), {
  ready: false,
  reduced: false,
});

const emit = defineEmits<{
  /** done=像素瓦片揭示播完；skip=点击 / Esc 跳过 */
  (e: "done" | "skip"): void;
}>();

const clipId = `site-loader-fill-${useId().replace(/:/g, "")}`;

/** 0..100 的当前进度（缓动逼近目标） */
const progress = ref(0);
/** 揭示阶段：canvas 开始逐格缩没 */
const revealing = ref(false);
/** 揭示完全结束 */
const revealed = ref(false);

const canvasRef = ref<HTMLCanvasElement | null>(null);
const logoSvgRef = ref<SVGSVGElement | null>(null);
const doneEmitted = ref(false);

const finished = computed(() => props.ready && progress.value >= 99.5);
const rounded = computed(() => Math.round(progress.value));
// 字标文字的实际包围盒：填充层按进度从左向右裁剪（字体未就绪时回退到整个 viewBox）
// 描边会向两侧溢出，裁剪框需带上，否则 100% 时末字仍露出描边
const STROKE_PAD = 4;
const textBox = ref({ x: 0, width: 672 });
const fillWidth = computed(() => (rounded.value / 100) * (textBox.value.width + STROKE_PAD * 2));

function measureTextBox() {
  const svg = logoSvgRef.value;
  const text = svg?.querySelector("text");
  if (!svg || !text) return;
  try {
    const box = (text as SVGTextElement).getBBox();
    if (box.width > 0) textBox.value = { x: box.x, width: box.width };
  } catch {
    // 隐藏或尚未挂载时 getBBox 可能抛错，保持回退值
  }
}

let progressRaf = 0;
let currentDisplay = 0;
let doneTimer: ReturnType<typeof setTimeout> | null = null;

function clampProgress(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

/** 进度缓动：easeOutQuart，时长 360–900ms */
function animateProgress(to: number) {
  const target = clampProgress(to);
  const from = currentDisplay;
  const delta = Math.abs(target - from);
  if (delta < 0.01) return;

  const duration = props.reduced ? 0 : Math.max(360, Math.min(900, 200 + 9 * delta));
  const start = performance.now();

  const tick = (now: number) => {
    const t = duration ? Math.max(0, Math.min(1, (now - start) / duration)) : 1;
    const value = clampProgress(from + (target - from) * (1 - Math.pow(1 - t, 4)));
    currentDisplay = value;
    progress.value = value;
    if (t < 1) {
      progressRaf = requestAnimationFrame(tick);
    }
  };

  cancelAnimationFrame(progressRaf);
  progressRaf = requestAnimationFrame(tick);
}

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
let grid: {
  ctx: CanvasRenderingContext2D;
  cols: number;
  rows: number;
  cell: number;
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
  const { ctx, cols, cell, thresholds, flashAccent, bg, ink, accent } = g;
  const width = window.innerWidth;
  const height = window.innerHeight;

  ctx.clearRect(0, 0, width, height);
  for (let i = 0; i < thresholds.length; i += 1) {
    const elapsed = time - thresholds[i]!;
    if (elapsed >= FLASH_UNIT + SHRINK_UNIT) continue;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = col * cell;
    const y = row * cell;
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
  // 本次揭示的固定种子：同一轮内阈值稳定，不随帧闪烁
  const seed = (Math.random() * 0xffffffff) >>> 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c;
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

  grid = { ctx, cols, rows, cell, thresholds, flashAccent, bg, ink, accent };
}

function startReveal() {
  if (revealing.value || revealed.value) return;
  revealing.value = true;
  revealStart = performance.now();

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
  measureTextBox();
  // 字体加载完成后再量一次，避免回退字体的宽度偏差
  document.fonts?.ready.then(measureTextBox).catch(() => {});
  buildGrid();

  resizeObserver = new ResizeObserver(() => {
    buildGrid();
    if (grid && revealing.value && !revealed.value) drawTiles(0);
  });
  resizeObserver.observe(document.documentElement);

  // 目标进度：ready 时 100，否则停在 68% 左右（虚拟进度，由页面加载事件驱动到 100）
  if (props.ready) animateProgress(100);
  else animateProgress(68);
});

// ready → 进度冲 100；到 99.5% 后启动揭示
watch(
  () => props.ready,
  isReady => {
    if (isReady) animateProgress(100);
  },
);

watch(
  finished,
  isFinished => {
    if (!isFinished || revealing.value || revealed.value) return;
    // 等一帧让 100% 显示后再启动揭示
    nextTick(() => {
      if (doneTimer) clearTimeout(doneTimer);
      doneTimer = setTimeout(() => startReveal(), props.reduced ? 0 : 320);
    });
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  cancelAnimationFrame(progressRaf);
  cancelAnimationFrame(canvasRaf);
  if (doneTimer) clearTimeout(doneTimer);
  if (revealTimer) clearTimeout(revealTimer);
  resizeObserver?.disconnect();
  document.documentElement.classList.remove("site-loader-active");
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
      document.querySelectorAll('[data-scroll-reveal]:not([data-revealed])').forEach(function (el) {
        el.setAttribute('data-revealed', '');
      });
    "
    @click="skip"
  >
    <canvas ref="canvasRef" class="loader__tiles" aria-hidden="true" />

    <div class="loader__copy" aria-hidden="true">
      <svg ref="logoSvgRef" class="loader__logo" viewBox="0 0 672 200" role="presentation" shape-rendering="geometricPrecision">
        <defs>
          <clipPath :id="clipId" clipPathUnits="userSpaceOnUse">
            <rect :x="textBox.x - STROKE_PAD" y="0" :width="fillWidth" height="200" />
          </clipPath>
        </defs>
        <!-- 幽灵描边层：浅墨细线打底，不抢主体 -->
        <text
          x="336"
          y="150"
          text-anchor="middle"
          class="loader__logo-text loader__logo-text--ghost"
          fill="none"
          stroke="var(--loader-ink)"
          stroke-width="3"
          stroke-linejoin="round"
        >
          IMQI1
        </text>
        <!-- 实心填充层：随进度从左向右推进，IM 墨色、QI1 品牌红 -->
        <text x="336" y="150" text-anchor="middle" class="loader__logo-text loader__logo-text--fill" :clip-path="`url(#${clipId})`">
          <tspan fill="var(--loader-ink)">IM</tspan><tspan fill="var(--loader-red)">QI1</tspan>
        </text>
      </svg>

      <!-- 进度条 + 百分比：站点红填充的圆角细条 -->
      <div class="loader__meter">
        <div class="loader__meter-track">
          <span class="loader__meter-fill" :style="{ width: `${rounded}%` }" />
        </div>
        <span class="loader__pct">{{ rounded }}%</span>
      </div>

      <p class="loader__label">正在加载</p>
    </div>

    <div
      class="loader__sr-only"
      role="progressbar"
      aria-label="页面加载进度"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="rounded"
    >
      {{ finished ? "页面已就绪" : `页面加载中，${rounded}%` }}
    </div>
  </div>
</template>

<style scoped>
/* 注册为可过渡颜色：加载完成时强调色从红平滑过渡到站点蓝 */
@property --loader-accent {
  syntax: "<color>";
  inherits: true;
  initial-value: #dc2626;
}

.loader {
  --loader-bg: #ffffff;
  --loader-ink: #0f172a;
  --loader-red: #dc2626;
  --loader-blue: #2563eb;
  --loader-accent: var(--loader-red);

  position: fixed;
  inset: 0;
  z-index: 999;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: var(--loader-bg);
  color: var(--loader-ink);
  transition:
    opacity 0.36s,
    --loader-accent 0.9s ease;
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
  --loader-red: #ef4444;
  --loader-blue: #60a5fa;
  --loader-accent: var(--loader-red);
}

.dark .loader::before {
  background-image: radial-gradient(rgb(248 250 252 / 0.07) 1px, transparent 1px);
}

/* 就绪：强调色转蓝，与下方蓝色主题的页面衔接（置于 .dark .loader 之后以压过暗色默认红） */
.loader.loader--done {
  --loader-accent: var(--loader-blue);
}

/* QI1 保持品牌红：不参与强调色向蓝的过渡 */
.loader__logo-accent {
  fill: var(--loader-red);
}

/* 避免页面滚动/过度滚动在加载期出现 */
:global(html.site-loader-active),
:global(html.site-loader-active body) {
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

.loader__logo {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}

.loader__logo-text {
  font-family: "Noto Serif SC", serif;
  font-size: 150px;
  font-weight: 900;
  letter-spacing: -0.03em;
}

.loader__logo-text--ghost {
  stroke-opacity: 0.28;
}

/* 进度条：细轨道 + 站点红填充 */
.loader__meter {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
}

.loader__meter-track {
  position: relative;
  flex: 1;
  height: 4px;
  overflow: hidden;
  border-radius: 9999px;
  background: rgb(100 116 139 / 0.22);
}

.dark .loader__meter-track {
  background: rgb(148 163 184 / 0.22);
}

.loader__meter-fill {
  position: absolute;
  inset-block: 0;
  left: 0;
  border-radius: 9999px;
  background: linear-gradient(90deg, transparent, var(--loader-accent));
  transition: width 0.12s linear;
}

.loader__pct {
  flex: none;
  min-width: 3.2ch;
  text-align: right;
  font-family: "JetBrainsMono", ui-monospace, monospace;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.08em;
  color: var(--loader-accent);
  font-variant-numeric: tabular-nums;
  transition: color 0.9s ease;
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

@media (prefers-reduced-motion: reduce) {
  .loader,
  .loader__copy,
  .loader__meter-fill {
    transition-duration: 0s;
  }
}
</style>
