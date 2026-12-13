import { nativeImage, type NativeImage } from "electron";

import type { OwnerState } from "./types";

/** 32×32 imqi1 书本标志 PNG：与 build/icon.png 同源，内嵌避免额外二进制资源 */
const ICON_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAADaElEQVR4nOxXS0hUYRQ+596ZO/jWdMRXZvbAVBKbGiEcKYIiQpzaCUEuI3q4aRVBtBC3Ba6CHmstJ2xhETQpBZNZZjhJQaaZJkpijpOjM/fvzOPO83cmdcbZ9C3m3v/c/5zv+1/nPyNAkiFAkpF0ASqeUafTqUEq2oWiWMD7jqKwlIa/3pvNZmewvc7QVOlimB/eX2CyzabWjFrNnbaIWOEGvcF4kYxtgJgBUcAYTDOEq/NTy125hZprDPA8ImghutP9RVF9KVhIiIC6BuNxMj2FdYAB/KQgBetwuW3p676iNFRhwc4FFLFWlwwfeBEEhGqS3o6AaX5yBq8A2U3yWQnvLyLkUuw2RNzLGGshE18Ajb7cR/7R0me6BWvDXGcwTpOILi83TLrsE0cHBwdX13LQNxir6XGDRGTqjjTmDZp75jyDCaFnkOoNiLMQA38W7L3+BoOX0ci9fXBGeRVl8O+v0GOIDL0PFvN4Dg8/W6Lp/O3pD5HTHsEPzL+6Lqco8AUkAVsngDHkmVUQB+RnSHms4/IiTI+luxNEBLYVOdvHpV7T0I/ECNBpNSdg6qvkaaRlAaRG5DDVbtXyKZ5vXASIDruHnJXTSXPYuH2YvJy4JQDmAkinkS8v0pEgnoxsgLwSQCGwxXB+nH4XEiTAjfQcb2LP0QJm5gI4w06mi58m4idAcLNTCsstpmWwe23aEtoPWZQBKAuM0yzBlwQKUOBbaVZWBSBpgpjU3O7xF6AoUMhFFaA6BUCtgS0S4CZP8WkRAFOyvBsTRW7XTWVCCjvqfu50X8ohpYUvGYlqL3kUhApg/kslFf4BVN0ck52strkik/GjB8LbHYFToZIEB1cARfnueUHU6+uNzcAp2YLhLq0GXpuGhD01I/5RczA2OQM9L97KHg4apMX8aFL5FkJwqL7pgiAIHRAbNorUYuk3PXQ3ag+f2VGcLY3M2hxpsRzpCn/ypt/UqLRDdsbUxP53JaWuKpqByhhxJDrxxuLSffaisortIrK79lVXIcQm/ywz4ezUxKd5xcad4oMGo5727wGqTCKKTcoplPexlTxTOAQPyP4twgeQLgjZujgnPbdaO1dCv20A+vrTNVTs36PAtT7qGZnh9YH+7juwTmxIgIJaw0mtBJLW0v/YChvEpgTEA///nP4FAAD//0+a7kEAAAAGSURBVAMAVEYQ6owHG94AAAAASUVORK5CYII=";

/** 各状态的右下角徽标：在线绿点、忙碌红圈加斜杠、离开黄点、隐身/离线灰点 */
const BADGES: Record<OwnerState, { color: [number, number, number]; slash?: boolean }> = {
  online: { color: [34, 197, 94] },
  busy: { color: [239, 68, 68], slash: true },
  away: { color: [245, 158, 11] },
  invisible: { color: [148, 163, 184] },
  offline: { color: [100, 116, 139] },
};

const stateIcons = new Map<OwnerState, NativeImage>();

export function createTrayIcon(state?: OwnerState): NativeImage {
  const base = nativeImage.createFromBuffer(Buffer.from(ICON_PNG_BASE64, "base64"));
  // macOS 菜单栏用 18pt 模板图标，不适合叠彩色徽标
  if (process.platform === "darwin") return base.resize({ width: 18, height: 18 });
  if (!state) return base;
  const cached = stateIcons.get(state);
  if (cached) return cached;
  const icon = withBadge(base, state);
  stateIcons.set(state, icon);
  return icon;
}

function withBadge(base: NativeImage, state: OwnerState): NativeImage {
  const { width, height } = base.getSize();
  const pixels = Buffer.from(base.toBitmap());
  const { color, slash } = BADGES[state];
  const radius = Math.max(3.5, width * 0.21);
  const cx = width - radius - 1.5;
  const cy = height - radius - 1.5;

  // 白色描边保证在深色/浅色任务栏上都清晰
  fillCircle(pixels, width, height, cx, cy, radius + Math.max(1, width * 0.05), 255, 255, 255);
  fillCircle(pixels, width, height, cx, cy, radius, color[0], color[1], color[2]);
  if (slash) {
    const offset = radius * 0.55;
    drawLine(
      pixels,
      width,
      height,
      cx - offset,
      cy - offset,
      cx + offset,
      cy + offset,
      Math.max(1.4, width * 0.06),
    );
  }
  return nativeImage.createFromBitmap(pixels, { width, height });
}

/** 绘制抗锯齿实心圆；pixels 为 BGRA 预乘 alpha（与 nativeImage.toBitmap 一致） */
function fillCircle(
  pixels: Buffer,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  r: number,
  g: number,
  b: number,
): void {
  const minX = Math.max(0, Math.floor(cx - radius - 1));
  const maxX = Math.min(width - 1, Math.ceil(cx + radius + 1));
  const minY = Math.max(0, Math.floor(cy - radius - 1));
  const maxY = Math.min(height - 1, Math.ceil(cy + radius + 1));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const coverage = Math.min(1, Math.max(0, radius + 0.5 - distance));
      if (coverage > 0) blendPixel(pixels, width, x, y, r, g, b, coverage);
    }
  }
}

/** 绘制抗锯齿白色斜杠（禁止符号） */
function drawLine(
  pixels: Buffer,
  width: number,
  height: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
): void {
  const minX = Math.max(0, Math.floor(Math.min(x1, x2) - thickness));
  const maxX = Math.min(width - 1, Math.ceil(Math.max(x1, x2) + thickness));
  const minY = Math.max(0, Math.floor(Math.min(y1, y2) - thickness));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(y1, y2) + thickness));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const distance = distanceToSegment(x + 0.5, y + 0.5, x1, y1, x2, y2);
      const coverage = Math.min(1, Math.max(0, thickness / 2 + 0.5 - distance));
      if (coverage > 0) blendPixel(pixels, width, x, y, 255, 255, 255, coverage);
    }
  }
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSquared));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function blendPixel(
  pixels: Buffer,
  width: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  coverage: number,
): void {
  const index = (y * width + x) * 4;
  const srcAlpha = Math.min(1, Math.max(0, coverage));
  const dstAlpha = pixels[index + 3] / 255;
  const outAlpha = srcAlpha + dstAlpha * (1 - srcAlpha);
  // BGRA 预乘 alpha：src 各通道先乘 alpha 再与 dst 混合
  pixels[index] = Math.round(b * srcAlpha + pixels[index] * (1 - srcAlpha));
  pixels[index + 1] = Math.round(g * srcAlpha + pixels[index + 1] * (1 - srcAlpha));
  pixels[index + 2] = Math.round(r * srcAlpha + pixels[index + 2] * (1 - srcAlpha));
  pixels[index + 3] = Math.round(outAlpha * 255);
}
