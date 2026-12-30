/** 页面切换像素瓦片渲染器运行在 Worker（OffscreenCanvas）中，Canvas 动画的 rAF 与主线程解耦。 */

export interface PageTilesColors {
  bg: string;
  ink: string;
  accent: string;
}

export interface PageTilesMetrics {
  width: number;
  height: number;
  dpr: number;
  colors: PageTilesColors;
}

export type PageTilesWorkerInMessage =
  | ({ type: "init"; canvas: OffscreenCanvas } & PageTilesMetrics)
  | ({ type: "cover" | "reveal"; run: number } & PageTilesMetrics)
  | { type: "idle" }
  | ({ type: "resize" } & PageTilesMetrics);

export type PageTilesWorkerOutMessage = { type: "opaque" | "covered" | "finished"; run: number };

export const PAGE_TILES_TIMING = {
  coverMs: 300,
  revealMs: 600,
  coverProgress: 1.2,
  coverOpaqueProgress: 1.0,
  revealProgress: 1.2,
  coverFlash: 0.1,
  revealFlash: 0.075,
  revealShrink: 0.11,
} as const;

export const PAGE_TILES_WORKER_SOURCE = `
let canvas = null;
let ctx = null;
let width = 1;
let height = 1;
let dpr = 1;
let colors = { bg: "#ffffff", ink: "#0f172a", accent: "#2563eb" };
let grid = null;
let frameCancel = null;
let currentPhase = "idle";
let lastProgress = 0;
let currentRun = 0;

const COVER_MS = ${PAGE_TILES_TIMING.coverMs};
const REVEAL_MS = ${PAGE_TILES_TIMING.revealMs};
const COVER_PROGRESS = ${PAGE_TILES_TIMING.coverProgress};
const COVER_OPAQUE_PROGRESS = ${PAGE_TILES_TIMING.coverOpaqueProgress};
const REVEAL_PROGRESS = ${PAGE_TILES_TIMING.revealProgress};
const COVER_FLASH = ${PAGE_TILES_TIMING.coverFlash};
const REVEAL_FLASH = ${PAGE_TILES_TIMING.revealFlash};
const REVEAL_SHRINK = ${PAGE_TILES_TIMING.revealShrink};

function scheduleTick(fn) {
  if (typeof requestAnimationFrame === "function") {
    let id = requestAnimationFrame(t => {
      id = 0;
      fn(t);
    });
    frameCancel = () => {
      if (id) cancelAnimationFrame(id);
    };
    return;
  }
  let tid = setTimeout(() => {
    tid = 0;
    fn(performance.now());
  }, 16);
  frameCancel = () => {
    if (tid) clearTimeout(tid);
  };
}

function cancelFrame() {
  if (frameCancel) {
    frameCancel();
    frameCancel = null;
  }
}

function buildGrid() {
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
  grid = { cols: cols, cell: cell, cover: cover, reveal: reveal, accentMask: accentMask };
}

function drawCover(progress) {
  if (!grid || !ctx) return;
  const cols = grid.cols;
  const cell = grid.cell;
  const cover = grid.cover;
  const accentMask = grid.accentMask;
  ctx.clearRect(0, 0, width, height);
  for (let i = 0; i < cover.length; i += 1) {
    if (progress < cover[i]) continue;
    const elapsed = progress - cover[i];
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * cell;
    ctx.fillStyle = elapsed < COVER_FLASH ? (accentMask[i] ? colors.accent : colors.ink) : colors.bg;
    ctx.fillRect(x, y, cell + 1, cell + 1);
  }
}

function drawReveal(progress) {
  if (!grid || !ctx) return;
  const cols = grid.cols;
  const cell = grid.cell;
  const reveal = grid.reveal;
  const accentMask = grid.accentMask;
  ctx.clearRect(0, 0, width, height);
  for (let i = 0; i < reveal.length; i += 1) {
    const elapsed = progress - reveal[i];
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * cell;
    if (elapsed < 0) {
      ctx.fillStyle = colors.bg;
      ctx.fillRect(x, y, cell + 1, cell + 1);
      continue;
    }
    if (elapsed >= REVEAL_FLASH + REVEAL_SHRINK) continue;
    ctx.fillStyle = accentMask[i] ? colors.accent : colors.ink;
    if (elapsed < REVEAL_FLASH) {
      ctx.fillRect(x, y, cell + 1, cell + 1);
      continue;
    }
    const inset = cell * 0.42 * ((elapsed - REVEAL_FLASH) / REVEAL_SHRINK);
    ctx.fillRect(x + inset, y + inset, cell + 1 - inset * 2, cell + 1 - inset * 2);
  }
}

function applySize(nextWidth, nextHeight, nextDpr, nextColors) {
  width = Math.max(1, nextWidth);
  height = Math.max(1, nextHeight);
  dpr = nextDpr;
  if (nextColors) colors = nextColors;
  if (!canvas) return;
  const pxW = Math.round(width * dpr);
  const pxH = Math.round(height * dpr);
  if (canvas.width !== pxW || canvas.height !== pxH) {
    canvas.width = pxW;
    canvas.height = pxH;
  }
  if (!ctx) ctx = canvas.getContext("2d");
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function startCover(run) {
  cancelFrame();
  currentPhase = "cover";
  currentRun = run;
  buildGrid();
  const start = performance.now();
  let opaqueSent = false;
  const tick = now => {
    const t = Math.min(1, (now - start) / COVER_MS);
    lastProgress = t * COVER_PROGRESS;
    drawCover(lastProgress);
    if (!opaqueSent && lastProgress >= COVER_OPAQUE_PROGRESS) {
      opaqueSent = true;
      self.postMessage({ type: "opaque", run: currentRun });
    }
    if (t < 1) {
      scheduleTick(tick);
      return;
    }
    lastProgress = COVER_PROGRESS;
    drawCover(COVER_PROGRESS);
    self.postMessage({ type: "covered", run: currentRun });
  };
  lastProgress = 0;
  drawCover(0);
  scheduleTick(tick);
}

function startReveal(run) {
  cancelFrame();
  currentPhase = "reveal";
  currentRun = run;
  buildGrid();
  drawCover(COVER_PROGRESS);
  const start = performance.now();
  const tick = now => {
    const t = Math.min(1, (now - start) / REVEAL_MS);
    lastProgress = t * REVEAL_PROGRESS;
    drawReveal(lastProgress);
    if (t < 1) {
      scheduleTick(tick);
      return;
    }
    lastProgress = REVEAL_PROGRESS;
    drawReveal(REVEAL_PROGRESS);
    self.postMessage({ type: "finished", run: currentRun });
  };
  lastProgress = 0;
  scheduleTick(tick);
}

self.onmessage = event => {
  const data = event.data || {};
  if (data.type === "init") {
    canvas = data.canvas;
    applySize(data.width, data.height, data.dpr, data.colors);
    return;
  }
  if (data.type === "cover") {
    applySize(data.width, data.height, data.dpr, data.colors);
    startCover(data.run || 0);
    return;
  }
  if (data.type === "reveal") {
    applySize(data.width, data.height, data.dpr, data.colors);
    startReveal(data.run || 0);
    return;
  }
  if (data.type === "idle") {
    cancelFrame();
    currentPhase = "idle";
    if (ctx) ctx.clearRect(0, 0, width, height);
    return;
  }
  if (data.type === "resize") {
    applySize(data.width, data.height, data.dpr, data.colors);
    buildGrid();
    if (currentPhase === "cover") drawCover(lastProgress);
    else if (currentPhase === "reveal") drawReveal(lastProgress);
    else if (ctx) ctx.clearRect(0, 0, width, height);
  }
};
`;
