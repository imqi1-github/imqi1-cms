import { siteConfig } from "~~/site.config";

/**
 * 本站 CDN 图片按需缩放/转格式（腾讯云数据万象 imageMogr2 查询参数）。
 *
 * 只处理本站 CDN 上的静态位图：站外图片、GIF/SVG、带查询串或 `#live` 实况照片一律原样返回，
 * 避免破坏实况照片的内嵌视频提取或第三方的动态图/签名链接。
 */

const PROCESSABLE_EXT_RE = /\.(?:jpe?g|png|webp)$/i;
const DEFAULT_QUALITY = 75;
const CARD_IMAGE_WIDTHS = [400, 640, 800, 960, 1280] as const;

function cdnOrigin(): string | null {
  const cdnUrl = siteConfig.site.cdnUrl;
  if (!cdnUrl) return null;
  try {
    return new URL(cdnUrl).origin;
  } catch {
    return null;
  }
}

function buildTransformedUrl(src: string | null | undefined, width: number, quality: number): string | null {
  if (!src) return null;
  if (!Number.isFinite(width) || width <= 0) return null;
  if (src.startsWith("/")) return null;
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const origin = cdnOrigin();
  if (!origin || url.origin !== origin) return null;
  if (url.search || url.hash) return null;
  if (!PROCESSABLE_EXT_RE.test(url.pathname)) return null;
  const q = Math.min(100, Math.max(1, Math.round(Number.isFinite(quality) ? quality : DEFAULT_QUALITY)));
  return `${url.origin}${url.pathname}?imageMogr2/thumbnail/${Math.round(width)}x/format/webp/quality/${q}`;
}

/** 返回指定宽度的压缩 WebP 地址；不可处理时原样返回 */
export function optimizedImageUrl(src: string | null | undefined, width: number, quality = DEFAULT_QUALITY): string {
  if (!src) return "";
  return buildTransformedUrl(src, width, quality) ?? src;
}

/** 生成响应式 srcset（不可处理时返回空串，模板以 `|| undefined` 省略属性） */
export function responsiveImageSrcSet(
  src: string | null | undefined,
  widths: readonly number[] = CARD_IMAGE_WIDTHS,
  quality = DEFAULT_QUALITY,
): string {
  if (!src) return "";
  const candidates: string[] = [];
  for (const width of widths) {
    const url = buildTransformedUrl(src, width, quality);
    if (!url) return "";
    candidates.push(`${url} ${Math.round(width)}w`);
  }
  return candidates.join(", ");
}
