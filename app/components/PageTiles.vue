<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

import type { PageTilesProps } from "~/types/components/page-tiles";
import type { PageTilesColors, PageTilesMetrics, PageTilesWorkerInMessage, PageTilesWorkerOutMessage } from "~/utils/pageTilesWorker";
import { PAGE_TILES_TIMING, PAGE_TILES_WORKER_SOURCE } from "~/utils/pageTilesWorker";

/**
 * 页面切换转场：与首屏加载器同款的像素瓦片 Canvas。
 *
 * cover：瓦片自上而下、随机错落地盖满屏幕（刚落下的瓦片闪一下墨色/蓝色）；
 * reveal：页面就绪后，瓦片再次闪一下并逐格向中心收缩消失，露出新页面。
 *
 * 渲染跑在 OffscreenCanvas Worker 里：切页瞬间主线程要挂载新页、跑响应式更新，
 * 主线程 rAF 会被长任务挤掉 100ms+（瓦片看起来卡一下再继续）；Worker 里逐帧绘制不随主线程阻塞。
 * 不支持 transferControlToOffscreen 或 Worker 起不来时退回主线程 Canvas。
 */
const props = withDefaults(defineProps<PageTilesProps>(), {
  phase: "idle",
});

const emit = defineEmits<{
  /** opaque=瓦片已铺满视口可放行导航；covered=cover 动画播完；finished=reveal 动画播完 */
  (e: "opaque" | "covered" | "finished"): void;
}>();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const canvasKey = ref(0);

let worker: Worker | null = null;
let workerUrl: string | null = null;
let workerOwnsCanvas = false;
let workerBroken = false;
let runId = 0;
let unmounted = false;
let resizeTimer: ReturnType<typeof setTimeout> | null = null;

function readMetrics(): PageTilesMetrics {
  const canvas = canvasRef.value;
  const style = canvas ? getComputedStyle(canvas) : null;
  const readVar = (name: string, fallback: string) => {
    const value = style?.getPropertyValue(name).trim();
    return value || fallback;
  };
  return {
    width: Math.max(1, window.innerWidth),
    height: Math.max(1, window.innerHeight),
    dpr: Math.min(2, window.devicePixelRatio || 1),
    colors: {
      bg: readVar("--pt-bg", "#ffffff"),
      ink: readVar("--pt-ink", "#0f172a"),
      accent: readVar("--pt-accent", "#2563eb"),
    } satisfies PageTilesColors,
  };
}

/* ── Worker 路径 ── */

function emitOpaque(run: number): void {
  if (unmounted || run !== runId || props.phase !== "cover") return;
  emit("opaque");
}

function emitPhaseDone(phase: PageTilesProps["phase"], run: number): void {
  if (unmounted || run !== runId || props.phase !== phase) return;
  if (phase === "cover") emit("covered");
  else if (phase === "reveal") emit("finished");
}

function startWorker(): boolean {
  if (workerBroken) return false;
  const canvas = canvasRef.value;
  if (!canvas || typeof Worker === "undefined" || !("transferControlToOffscreen" in HTMLCanvasElement.prototype)) {
    return false;
  }
  try {
    const offscreen = canvas.transferControlToOffscreen();
    workerUrl = URL.createObjectURL(new Blob([PAGE_TILES_WORKER_SOURCE], { type: "text/javascript" }));
    worker = new Worker(workerUrl);
    workerOwnsCanvas = true;
    worker.onmessage = event => {
      const data = event.data as PageTilesWorkerOutMessage | undefined;
      if (!data || data.run !== runId) return;
      if (data.type === "opaque") emitOpaque(data.run);
      else if (data.type === "covered") emitPhaseDone("cover", data.run);
      else if (data.type === "finished") emitPhaseDone("reveal", data.run);
    };
    worker.onerror = () => {
      // Worker 运行期挂掉：该 canvas 已 transfer 无法主线程接管，重建 canvas 后走主线程兜底
      if (unmounted) return;
      const phase = props.phase;
      const run = runId;
      stopWorker();
      workerBroken = true;
      canvasKey.value += 1;
      nextTick(() => {
        if (unmounted || phase === "idle" || props.phase !== phase || runId !== run) return;
        runMainPhase(phase, run);
      });
    };
    worker.postMessage({ type: "init", canvas: offscreen, ...readMetrics() } satisfies PageTilesWorkerInMessage, [offscreen]);
    return true;
  } catch {
    stopWorker();
    return false;
  }
}

function stopWorker(): void {
  if (worker) {
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
    worker = null;
  }
  if (workerUrl) {
    URL.revokeObjectURL(workerUrl);
    workerUrl = null;
  }
  workerOwnsCanvas = false;
}

function postToWorker(message: PageTilesWorkerInMessage): void {
  worker?.postMessage(message);
}

/* ── 主线程兜底（无 OffscreenCanvas 支持时） ── */

const COVER_MS = PAGE_TILES_TIMING.coverMs;
const REVEAL_MS = PAGE_TILES_TIMING.revealMs;
const COVER_PROGRESS = PAGE_TILES_TIMING.coverProgress;
const COVER_OPAQUE_PROGRESS = PAGE_TILES_TIMING.coverOpaqueProgress;
const REVEAL_PROGRESS = PAGE_TILES_TIMING.revealProgress;
const COVER_FLASH = PAGE_TILES_TIMING.coverFlash;
const REVEAL_FLASH = PAGE_TILES_TIMING.revealFlash;
const REVEAL_SHRINK = PAGE_TILES_TIMING.revealShrink;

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
let gridKey = "";
let raf = 0;
let mainPhase: PageTilesProps["phase"] = "idle";
let lastProgress = 0;

function buildMainGrid(): boolean {
  const canvas = canvasRef.value;
  if (!canvas) return false;
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return false;

  const m = readMetrics();
  const key = `${m.width}x${m.height}@${m.dpr}`;
  if (gridKey !== key) {
    canvas.width = Math.round(m.width * m.dpr);
    canvas.height = Math.round(m.height * m.dpr);
    canvas.style.width = `${m.width}px`;
    canvas.style.height = `${m.height}px`;
    ctx.setTransform(m.dpr, 0, 0, m.dpr, 0, 0);
    gridKey = key;
  }

  const cell = Math.max(44, Math.min(80, Math.round(m.width / 24)));
  const cols = Math.ceil(m.width / cell);
  const rows = Math.ceil(m.height / cell);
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

  grid = { ctx, cols, cell, cover, reveal, accentMask, bg: m.colors.bg, ink: m.colors.ink, accent: m.colors.accent };
  return true;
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

function cancelMainLoop() {
  cancelAnimationFrame(raf);
  raf = 0;
}

function runMainPhase(phase: PageTilesProps["phase"], run: number) {
  if (unmounted || run !== runId || props.phase !== phase) return;
  cancelMainLoop();
  mainPhase = phase;
  if (phase === "idle") {
    if (grid) grid.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    return;
  }
  if (!buildMainGrid()) {
    if (phase === "cover") emitOpaque(run);
    emitPhaseDone(phase, run);
    return;
  }
  const isCover = phase === "cover";
  const start = performance.now();
  const duration = isCover ? COVER_MS : REVEAL_MS;
  const progress = isCover ? COVER_PROGRESS : REVEAL_PROGRESS;
  let opaqueSent = false;
  lastProgress = 0;
  if (isCover) drawCover(0);
  const tick = (now: number) => {
    if (unmounted || run !== runId || props.phase !== phase) {
      cancelMainLoop();
      return;
    }
    const t = Math.min(1, (now - start) / duration);
    lastProgress = t * progress;
    if (isCover) {
      drawCover(lastProgress);
      if (!opaqueSent && lastProgress >= COVER_OPAQUE_PROGRESS) {
        opaqueSent = true;
        emitOpaque(run);
      }
    } else {
      drawReveal(lastProgress);
    }
    if (t < 1) {
      raf = requestAnimationFrame(tick);
      return;
    }
    raf = 0;
    if (isCover) {
      drawCover(COVER_PROGRESS);
      emitPhaseDone("cover", run);
    } else {
      drawReveal(REVEAL_PROGRESS);
      emitPhaseDone("reveal", run);
    }
  };
  raf = requestAnimationFrame(tick);
}

/* ── 相位分发 ── */

function applyPhase(phase: PageTilesProps["phase"]) {
  if (!canvasRef.value) return;
  if (phase !== "idle" && phase !== "cover" && phase !== "reveal") return;
  runId += 1;
  const run = runId;

  if (phase === "idle") {
    if (workerOwnsCanvas) postToWorker({ type: "idle" });
    else runMainPhase("idle", run);
    return;
  }

  if (!workerOwnsCanvas && !startWorker()) {
    runMainPhase(phase, run);
    return;
  }

  postToWorker({ type: phase, run, ...readMetrics() });
}

const onResize = () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (props.phase === "idle") return;
    if (workerOwnsCanvas) {
      // 改尺寸后按新画布重绘当前帧，不重放相位（重放会把 cover/reveal 从 0 重播）
      postToWorker({ type: "resize", ...readMetrics() });
      return;
    }
    if (mainPhase === "idle") return;
    if (!buildMainGrid()) return;
    if (mainPhase === "cover") drawCover(lastProgress);
    else drawReveal(lastProgress);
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
  unmounted = true;
  runId += 1;
  cancelMainLoop();
  stopWorker();
  if (resizeTimer) clearTimeout(resizeTimer);
  window.removeEventListener("resize", onResize);
});
</script>

<template>
  <div v-show="phase !== 'idle'" class="page-tiles" aria-hidden="true">
    <canvas :key="canvasKey" ref="canvasRef" class="page-tiles__canvas" />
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
