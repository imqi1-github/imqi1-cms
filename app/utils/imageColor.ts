import type { ImageAccent, ImageAccentOptions } from "~/types/utils/image-color";
import { isOwnImageSrc } from "~/utils/asset";

// 采样边长：48×48 足以代表整体色调，逐像素开销可忽略
const SAMPLE_SIZE = 48;

// 单个像素的色度（max-min）低于此值视为灰白黑，不参与色调统计
const PIXEL_MIN_CHROMA = 24;

// 有彩像素占全部像素的比例低于此值：整张图基本是灰阶（截图、纯文字图、黑白照），没有可用色调
const MIN_COLORFUL_RATIO = 0.2;

// 色相分桶数：每桶 30°，足够区分主色又不会把相近色相拆散
const HUE_BUCKETS = 12;

// 发光色的亮度与饱和度：原始像素直接当光斑会偏暗浑浊，只取色相、亮度和饱和度重新给定
const GLOW_LIGHTNESS = 0.66;
const GLOW_SATURATION = 0.55;

// 灰阶图的平均亮度高于此值视为「偏白」：白底上白光不可见，改用浅灰光
const WHITE_LIGHTNESS = 0.85;

/** 偏白图片的光色：浅灰，在白底上仍能分辨 */
export const GLOW_ON_WHITE: [number, number, number] = [190, 190, 190];
/** 偏灰图片（无彩像素平均亮度未到偏白）的光色：白 */
export const GLOW_ON_GRAY: [number, number, number] = [255, 255, 255];
/** 读不到像素（跨域、未加载、不支持位图）时的兜底光色：中性灰 */
export const GLOW_FALLBACK: [number, number, number] = [150, 150, 150];

/**
 * 取图片的整体色调（用于 glow 跟随图片颜色）。
 *
 * 不用全图平均色：照片里的阴影、白色区域会把色调稀释掉，同一组照片有的达标有的不达标。
 * 改为只统计有彩像素，取其中占比最大的色相桶作为主色调。
 *
 * 灰阶图（白底截图、黑白照）取不到色相：按无彩像素的平均亮度二分——偏白用浅灰光、偏灰用白光；
 * 只有完全读不到像素时才返回 null，由调用方回落中性灰。
 *
 * 只读取页面上已加载的本站图片（不产生网络请求）；非本站图片、未加载完的图片一律返回 null。
 */
export async function getImageAccent(image: HTMLImageElement, options: ImageAccentOptions = {}): Promise<ImageAccent> {
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas === "undefined") {
    return { rgb: null };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await loadBitmap(image);
    if (!bitmap) return { rgb: null };
    const context = new OffscreenCanvas(SAMPLE_SIZE, SAMPLE_SIZE).getContext("2d");
    if (!context) return { rgb: null };
    context.drawImage(bitmap, 0, 0);
    const data = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;

    const buckets = Array.from({ length: HUE_BUCKETS }, () => ({ weight: 0, hue: 0 }));
    let total = 0;
    let colorful = 0;
    let lightnessSum = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 125) continue;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      total += 1;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const chroma = max - min;
      if (chroma < PIXEL_MIN_CHROMA) {
        lightnessSum += (max + min) / 2 / 255;
        continue;
      }
      colorful += 1;

      const hue = hueDegrees(r, g, b, max, min, chroma);
      const bucket = buckets[Math.min(HUE_BUCKETS - 1, Math.floor(hue / (360 / HUE_BUCKETS)))];
      if (!bucket) continue;
      // 色度越高越能代表这一像素的色相，按色度加权，避免淡色像素把主色相拉偏
      bucket.weight += chroma;
      bucket.hue += hue * chroma;
    }

    if (!total) return { rgb: null };
    if (colorful / total < MIN_COLORFUL_RATIO) {
      return { rgb: neutralGlow(lightnessSum / (total - colorful)) };
    }

    let dominant = buckets[0];
    for (const bucket of buckets) {
      if (bucket.weight > (dominant?.weight ?? 0)) dominant = bucket;
    }
    if (!dominant || !dominant.weight) return { rgb: null };
    const hue = dominant.hue / dominant.weight / 360;
    return { rgb: hueToRgb(options.invert ? (hue + 0.5) % 1 : hue, GLOW_SATURATION, GLOW_LIGHTNESS) };
  } catch {
    return { rgb: null };
  } finally {
    bitmap?.close();
  }
}

/** 灰阶图按平均亮度选光色：偏白用浅灰、偏灰用白 */
export function neutralGlow(meanLightness: number): [number, number, number] {
  return [...(meanLightness >= WHITE_LIGHTNESS ? GLOW_ON_WHITE : GLOW_ON_GRAY)];
}

const BITMAP_OPTIONS = { resizeWidth: SAMPLE_SIZE, resizeHeight: SAMPLE_SIZE, resizeQuality: "low" as const };

/**
 * 取出缩到采样尺寸的位图：只复用页面上已解码的 <img>，不产生网络请求。
 * 非本站图片直接放弃取色（返回 null → 默认色）：第三方图床不允许跨域读取，
 * 既不读它的像素，也不为取色重新请求。
 */
async function loadBitmap(image: HTMLImageElement): Promise<ImageBitmap | null> {
  const src = image.currentSrc || image.src;
  if (!src || !isOwnImageSrc(src)) return null;
  if (!image.complete || !image.naturalWidth) return null;
  return createImageBitmap(image, BITMAP_OPTIONS);
}

/** RGB → 色相角（0–360），入参需保证 max > min */
function hueDegrees(r: number, g: number, b: number, max: number, min: number, chroma: number): number {
  let hue: number;
  if (max === r) hue = (g - b) / chroma + (g < b ? 6 : 0);
  else if (max === g) hue = (b - r) / chroma + 2;
  else hue = (r - g) / chroma + 4;
  return hue * 60;
}

function hueToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (x: number) => {
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)].map(v => Math.round(v * 255)) as [number, number, number];
}
