<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import type { PageTilesProps } from "~/types/components/page-tiles";

/**
 * 页面切换转场：与首屏加载器同款的像素瓦片 Canvas。
 *
 * cover：瓦片自上而下、随机错落地盖满屏幕（刚落下的瓦片闪一下墨色/蓝色）；
 * reveal：页面就绪后，瓦片再次闪一下并逐格向中心收缩消失，露出新页面。
 */
const props = withDefaults(defineProps<PageTilesProps>(), {
  phase: "idle",
});

const emit = defineEmits<{
  /** covered=瓦片已完全盖住；finished=瓦片已完全散开 */
  (e: "covered" | "finished"): void;
}>();

const COVER_MS = 300;
const REVEAL_MS = 600;
const COVER_PROGRESS = 1.2;
const REVEAL_PROGRESS = 1.2;
const COVER_FLASH = 0.1;
const REVEAL_FLASH = 0.075;
const REVEAL_SHRINK = 0.11;

const canvasRef = ref<HTMLCanvasElement | null>(null);

interface TileGrid {
  ctx: CanvasRenderingContext2D;
  cols: number;
  cell: number;
  cover: Float32Array;
  reveal: Float32Array;
  accentMask: Uint8Array;
  bg: string;
  ink: string;
  accent: string;
}

let grid: TileGrid | null = null;
let raf = 0;
let resizeTimer: ReturnType<typeof setTimeout> | null = null;

function readVar(style: CSSStyleDeclaration, name: string, fallback: string) {
  const value = style.getPropertyValue(name).trim();
  return value || fallback;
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

  const cell = Math.max(44, Math.min(80, Math.round(width / 24)));
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const cover = new Float32Array(cols * rows);
  const reveal = new Float32Array(cols * rows);
  const accentMask = new Uint8Array(cols * rows);
  const seed = (Math.random() * 0xffffffff) >>> 0;

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c;
      const rowBias = (r + 0.5) / rows;
      const colBias = (c + 0.5) / cols;
      let h = (Math.imul(r + 1, 73856093) ^ Math.imul(c + 1, 19349663) ^ seed) >>> 0;
      h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
      const rand = ((h ^ (h >>> 13)) >>> 0) / 4294967296;
      cover[i] = rowBias * 0.55 + colBias * 0.1 + rand * 0.35;

      let h2 = (Math.imul(r + 7, 83492791) ^ Math.imul(c + 11, 2971215073) ^ seed) >>> 0;
      h2 = Math.imul(h2 ^ (h2 >>> 15), 2246822519) >>> 0;
      const rand2 = ((h2 ^ (h2 >>> 13)) >>> 0) / 4294967296;
      reveal[i] = rowBias * 0.52 + colBias * 0.22 + rand2 * 0.26;
      accentMask[i] = rand2 < 0.22 ? 1 : 0;
    }
  }

  const style = getComputedStyle(canvas);
  const bg = readVar(style, "--pt-bg", "#ffffff");
  const ink = readVar(style, "--pt-ink", "#0f172a");
  const accent = readVar(style, "--pt-accent", "#2563eb");
  grid = { ctx, cols, cell, cover, reveal, accentMask, bg, ink, accent };
}

function drawCover(progress: number) {
  if (!grid) return;
  const { ctx, cols, cell, cover, accentMask, bg, ink, accent } = grid;
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  for (let i = 0; i < cover.length; i += 1) {
    if (progress < cover[i]!) continue;
    const elapsed = progress - cover[i]!;
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * cell;
    ctx.fillStyle = elapsed < COVER_FLASH ? (accentMask[i] ? accent : ink) : bg;
    ctx.fillRect(x, y, cell + 1, cell + 1);
  }
}

function drawReveal(progress: number) {
  if (!grid) return;
  const { ctx, cols, cell, reveal, accentMask, bg, ink, accent } = grid;
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  for (let i = 0; i < reveal.length; i += 1) {
    const elapsed = progress - reveal[i]!;
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * cell;
    if (elapsed < 0) {
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, cell + 1, cell + 1);
      continue;
    }
    if (elapsed >= REVEAL_FLASH + REVEAL_SHRINK) continue;
    ctx.fillStyle = accentMask[i] ? accent : ink;
    if (elapsed < REVEAL_FLASH) {
      ctx.fillRect(x, y, cell + 1, cell + 1);
      continue;
    }
    const inset = cell * 0.42 * ((elapsed - REVEAL_FLASH) / REVEAL_SHRINK);
    ctx.fillRect(x + inset, y + inset, cell + 1 - inset * 2, cell + 1 - inset * 2);
  }
}

function cancelLoop() {
  cancelAnimationFrame(raf);
  raf = 0;
}

function startCover() {
  if (!grid) buildGrid();
  if (!grid) {
    emit("covered");
    return;
  }
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / COVER_MS);
    drawCover(t * COVER_PROGRESS);
    if (t < 1) {
      raf = requestAnimationFrame(tick);
      return;
    }
    raf = 0;
    drawCover(COVER_PROGRESS);
    emit("covered");
  };
  drawCover(0);
  raf = requestAnimationFrame(tick);
}

function startReveal() {
  if (!grid) buildGrid();
  if (!grid) {
    emit("finished");
    return;
  }
  drawCover(COVER_PROGRESS);
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / REVEAL_MS);
    drawReveal(t * REVEAL_PROGRESS);
    if (t < 1) {
      raf = requestAnimationFrame(tick);
      return;
    }
    raf = 0;
    emit("finished");
  };
  raf = requestAnimationFrame(tick);
}

function applyPhase(phase: PageTilesProps["phase"]) {
  cancelLoop();
  if (!canvasRef.value) return;
  if (phase === "cover") {
    buildGrid();
    startCover();
    return;
  }
  if (phase === "reveal") {
    buildGrid();
    startReveal();
    return;
  }
  if (grid) grid.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
}

const onResize = () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (props.phase === "idle") {
      buildGrid();
      return;
    }
    applyPhase(props.phase);
  }, 160);
};

watch(
  () => props.phase,
  phase => {
    if (canvasRef.value) applyPhase(phase);
  },
  { flush: "post" },
);

onMounted(() => {
  if (props.phase !== "idle") applyPhase(props.phase);
  window.addEventListener("resize", onResize, { passive: true });
});

onBeforeUnmount(() => {
  cancelLoop();
  if (resizeTimer) clearTimeout(resizeTimer);
  window.removeEventListener("resize", onResize);
});
</script>

<template>
  <div v-show="phase !== 'idle'" class="page-tiles" aria-hidden="true">
    <canvas ref="canvasRef" class="page-tiles__canvas" />
  </div>
</template>

<style scoped>
.page-tiles {
  --pt-bg: #ffffff;
  --pt-ink: #0f172a;
  --pt-accent: #2563eb;

  position: fixed;
  inset: 0;
  z-index: 30;
  pointer-events: none;
}

.dark .page-tiles {
  --pt-bg: #020617;
  --pt-ink: #e2e8f0;
  --pt-accent: #60a5fa;
}

.page-tiles__canvas {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
