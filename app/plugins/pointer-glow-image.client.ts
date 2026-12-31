import { GLOW_FALLBACK, getImageAccent } from "~/utils/imageColor";

/**
 * 图片 glow 跟随图片整体颜色。
 *
 * 指针移入带 [data-glow-image] 的元素时，按其内部图片取色并以行内样式写进 --pointer-glow-color
 * （行内样式优先于样式表，故同时覆盖浅色 / 深色两档默认色）。
 * 读不到像素（跨域未放行、未加载完）时写中性灰，不沿用主题默认色。
 * data-glow-image="invert"：取主色相的互补色，用于封面这类光斑直接压在图上的场景，避免与图片同色而糊在一起。
 * data-glow-image="gray"：不取色，固定中性灰，用于视频这类没有可识别主色的宿主。
 * 灰阶图（偏白 / 偏灰）与读不到像素的图由 imageColor 决定浅灰 / 白 / 中性灰，不走主题默认色。
 *
 * 取色放在移入这一刻：glow 本就只在悬浮时出现，无需预扫描整页；
 * 正文动态插入的图片、轮播切换后的图片也都自然覆盖。结果按图片地址缓存，同一张图只取一次。
 */
export default defineNuxtPlugin(() => {
  // 移动端无悬浮，glow 整体关闭，取色也没有意义
  if (window.matchMedia("(max-width: 767px)").matches) return;

  const cache = new Map<string, string | null>();
  const pending = new Map<string, Promise<string | null>>();
  /** 指针当前停留的元素：只有它会在图片延迟加载时补取色 */
  let hovered: HTMLElement | null = null;
  /** 每个元素最近一次取色所用的图片地址，用于识别取色期间元素换了图 */
  const lastSource = new WeakMap<HTMLElement, string>();
  /** 取色结果缓存键：同一张图取不取反是两种结果 */
  const cacheKey = (src: string, invert: boolean) => (invert ? "!" + src : src);

  /** 按图片地址取色并缓存；image 为页面上对应的 <img>，同源时直接复用、不重复请求 */
  const read = (src: string, image: HTMLImageElement, invert: boolean): Promise<string | null> => {
    const key = cacheKey(src, invert);
    const hit = cache.get(key);
    if (hit !== undefined) return Promise.resolve(hit);
    const inflight = pending.get(key);
    if (inflight) return inflight;
    const task = getImageAccent(image, { invert })
      .then(result => (result.rgb ? result.rgb.join(" ") : null))
      .catch(() => null)
      .then(value => {
        cache.set(key, value);
        return value;
      })
      .finally(() => {
        pending.delete(key);
      });
    pending.set(key, task);
    return task;
  };

  /** 取色前的兜底：首次移入先亮中性灰，避免用主题默认色闪一下再换色 */
  const ensureFallback = (host: HTMLElement) => {
    if (!host.style.getPropertyValue("--pointer-glow-color")) host.style.setProperty("--pointer-glow-color", GLOW_FALLBACK.join(" "));
  };

  const apply = (host: HTMLElement) => {
    ensureFallback(host);
    const mode = host.getAttribute("data-glow-image");
    if (mode === "gray") {
      host.style.setProperty("--pointer-glow-color", GLOW_FALLBACK.join(" "));
      return;
    }
    const invert = mode === "invert";
    const image = host.querySelector<HTMLImageElement>("img");
    const src = image?.currentSrc || image?.src;
    // 懒加载的图片在进入视口前不渲染 <img>：等它加载完成时由下方 load 监听补取
    if (!src || !image) return;
    lastSource.set(host, src);
    void read(src, image, invert).then(value => {
      // 取色期间元素换过图时不写入，下一次移入会按新图重新取
      if (lastSource.get(host) !== src) return;
      host.style.setProperty("--pointer-glow-color", value ?? GLOW_FALLBACK.join(" "));
    });
  };

  document.addEventListener(
    "pointerover",
    event => {
      const host = (event.target as HTMLElement | null)?.closest?.<HTMLElement>("[data-glow-image]");
      if (!host) return;
      hovered = host;
      apply(host);
    },
    { passive: true },
  );

  document.addEventListener(
    "pointerout",
    event => {
      // 指针移出当前 glow 元素（或离开文档）后清空；仍在同一元素内移动时不处理
      const current = hovered;
      if (!current || (event.relatedTarget instanceof Node && current.contains(event.relatedTarget))) return;
      hovered = null;
    },
    { passive: true },
  );

  // load 不冒泡，只能在捕获阶段监听；仅对指针正停留的元素补取色
  document.addEventListener(
    "load",
    event => {
      if (!(event.target instanceof HTMLImageElement) || !hovered) return;
      if (hovered.contains(event.target)) apply(hovered);
    },
    true,
  );
});
