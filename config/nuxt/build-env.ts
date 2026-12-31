import { randomBytes } from "crypto";

import { isListPageRoutePattern } from "../../shared/cache-routes";
import { CDN_CACHED_ROUTES, SEARCH_PAGE_ROUTES } from "../../shared/constants";
import { getRedisConfig } from "../../shared/redis-config";
import { siteConfig } from "../../site.config";

export const isProduction = process.env.NODE_ENV === "production";

// —— 构建哈希:时间(YYYYMMDDHHmmss)+ 8位随机,用作 CDN 资产目录 static/<hash>
function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
function genBuildHash(): string {
  // 开发环境没有真正的构建产物版本号：资产走本地 _nuxt/、无 CDN hash 目录（见 buildHashDir），
  if (!isProduction) return "开发版";
  const d = new Date();
  const ts =
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}` +
    `${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
  return `${ts}-${randomBytes(4).toString("hex")}`;
}
export const buildHash = genBuildHash();
// 仅生产用 hash 作 CDN 资产目录;开发模式 buildHashDir 为空(资产走本地 _nuxt/,与旧版无 hash 文件一致)
export const buildHashDir = isProduction ? `/static/${buildHash}` : "";

export const hasCdn = siteConfig.site.cdnUrl && siteConfig.site.cdnUrl.startsWith("http");
export const cdnURL = isProduction && hasCdn ? `${siteConfig.site.cdnUrl}${buildHashDir}` : siteConfig.site.cdnUrl;
// 绝对 URL 原样返回，避免调用点对「定义处已带前缀」的值二次拼接
export const ABSOLUTE_RE = /^(https?:)?\/\//i;
export const publicCdnAsset = (p: string) => (isProduction && hasCdn && !ABSOLUTE_RE.test(p) ? `${siteConfig.site.cdnUrl}${p}` : p);
export const nitroIgnore = siteConfig.features.miniApi ? [] : ["api/mini/**"];
export const redisConfig = getRedisConfig();
export const SEARCH_PAGE_CACHE_SECONDS = 60 * 5;
// 源站页面缓存时长（site.config build.pageCacheSeconds，默认 6 小时）。
// 它只决定源站多久重渲染一次：边缘「缓存预刷新」回源验证时若命中源站缓存 → 只回 304。
// 边缘侧的新鲜度上界是 build.edgeCacheSeconds（默认 1 小时），两者刻意分开。
export const PAGE_CACHE_SECONDS = siteConfig.build.pageCacheSeconds;
// 内容页的边缘 TTL（远小于源站）：边缘到期回源验证命中源站缓存只回 304，不增加渲染量
export const EDGE_CACHE_SECONDS = siteConfig.build.edgeCacheSeconds;
// 列表/统计页的缓存时长（源站 + 边缘都用它）：短 TTL 让评论数等聚合数据尽快收敛
export const LIST_PAGE_SECONDS = siteConfig.build.listPageCacheSeconds;

// 每条页面规则 = 源站 ISR（配了 Redis 才有）+ CDN 边缘缓存头
//
// 列表/统计页（首页/分类/标签/归档/关于/站点地图）内嵌评论数等聚合数据，
// 写库后不提交边缘刷新，靠**边缘 TTL 短**收敛。
// 源站缓存保持长（pageCacheSeconds）：写库时删掉对应缓存键，下次回源即重新渲染，
// 源站渲染频率不变；边缘 TTL 短只是让边缘更频繁地来问一次（命中源站缓存，很便宜）。
export const pageCacheRules = Object.fromEntries(
  CDN_CACHED_ROUTES
    // 搜索页有单独的规则（源站缓存只在 Redis 开启时挂），不走这里
    .filter(path => !SEARCH_PAGE_ROUTES.includes(path))
    .map(path => {
      // 档位判定与运行时的响应头插件走同一份实现（shared/cache-routes），
      // 否则两套逻辑分叉时同一页面会被下发不同 TTL
      const edgeMaxAge = isListPageRoutePattern(path) ? LIST_PAGE_SECONDS : EDGE_CACHE_SECONDS;
      return [
        path,
        {
          // 源站缓存层：配了 Redis 用 Redis，没配就用文件缓存（.nitro/cache）——都不需要额外组件。
          // 开发环境不挂缓存（改了数据要立刻能看到），与 server/utils/cache/store.ts 的口径一致。
          ...(isProduction
            ? redisConfig
              ? { isr: PAGE_CACHE_SECONDS, cache: { maxAge: PAGE_CACHE_SECONDS, base: "redis" } }
              : { cache: { maxAge: PAGE_CACHE_SECONDS, base: "cache" } }
            : {}),
          ...(isProduction ? { headers: { "Cache-Control": `public, max-age=0, s-maxage=${edgeMaxAge}` } } : {}),
        },
      ];
    }),
);
