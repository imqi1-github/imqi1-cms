/**
 * EdgeOne 边缘函数：按 URL 查询参数缩放并转 WebP。
 * 触发规则只匹配带 eo-image 查询参数的请求，未带参数的普通图片与实况照片不进入函数。
 * 参数：eo-image=1&w=<宽度>&q=<质量 1-100>
 */
const IMAGE_FLAG = "eo-image";
const OPTIMIZABLE_PATH_RE = /\.(?:jpe?g|png|webp)$/i;
const DEFAULT_QUALITY = 75;
const MAX_WIDTH = 8192;

function parsePositiveInt(value, fallback, max) {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(max, Math.max(1, Math.round(parsed)));
}

async function handleRequest(request) {
  const url = new URL(request.url);
  const flag = url.searchParams.get(IMAGE_FLAG);
  if (flag !== "1" || !OPTIMIZABLE_PATH_RE.test(url.pathname)) {
    return fetch(request);
  }

  const width = parsePositiveInt(url.searchParams.get("w"), 0, MAX_WIDTH);
  const quality = parsePositiveInt(url.searchParams.get("q"), DEFAULT_QUALITY, 100);
  const image = { format: "webp", quality, avoidSizeIncrease: true };
  if (width > 0) image.width = width;

  try {
    return await fetch(request, { eo: { image } });
  } catch {
    return fetch(request);
  }
}

addEventListener("fetch", event => {
  event.respondWith(handleRequest(event.request));
});
