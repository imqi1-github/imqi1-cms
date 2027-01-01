import { siteConfig } from "~~/site.config";

/**
 * 本站 CDN 图片按需缩放/转 WebP（EdgeOne 边缘函数 `image-optimize` 的查询参数）。
 *
 * 只在 `siteConfig.edgeone.imageOptimize.enabled` 开启且 CDN 主机命中 `cdnHosts` 时生成处理地址；
 * 边缘函数仅匹配带 `eo-image=1` 的请求，原图与带 `#live` 的实况照片不会进入处理流程。
 * 只处理本站 CDN 上无查询串/无 hash 的 jpg/png/webp：站外图片、GIF/SVG、相对路径原样返回。
 */

const PROCESSABLE_EXT_RE = /\.(?:jpe?g|png|webp)$/i;

function cdnOrigin(): string | null {
  const config = siteConfig.edgeone.imageOptimize;
  if (!config.enabled) return null;
  const cdnUrl = siteConfig.site.cdnUrl;
  if (!cdnUrl) return null;
  try {
    const url = new URL(cdnUrl);
    const host = url.host.toLowerCase();
    const deployed = config.cdnHosts.some(item => item.trim().toLowerCase() === host);
    return deployed ? url.origin : null;
  } catch {
    return null;
  }
}

function buildTransformedUrl(src: string | null | undefined, width: number, quality: number): string | null {
  const config = siteConfig.edgeone.imageOptimize;
  if (!config.enabled) return null;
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
  const rawQuality = Number.isFinite(quality) ? quality : config.defaultQuality;
  const q = Math.min(100, Math.max(1, Math.round(rawQuality)));
  return `${url.origin}${url.pathname}?eo-image=1&w=${Math.round(width)}&q=${q}`;
}

/** 返回指定宽度的压缩 WebP 地址；配置关闭或不可处理时原样返回 */
export function optimizedImageUrl(
  src: string | null | undefined,
  width: number,
  quality = siteConfig.edgeone.imageOptimize.defaultQuality,
): string {
  if (!src) return "";
  return buildTransformedUrl(src, width, quality) ?? src;
}

/** 生成响应式 srcset（关闭或不可处理时返回空串，模板以 `|| undefined` 省略属性） */
export function responsiveImageSrcSet(
  src: string | null | undefined,
  widths: readonly number[] = siteConfig.edgeone.imageOptimize.cardWidths,
  quality = siteConfig.edgeone.imageOptimize.defaultQuality,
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
