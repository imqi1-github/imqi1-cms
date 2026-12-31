import type { NuxtConfig } from "@nuxt/schema";

import { PUBLIC_STATIC_API_ROUTES } from "../../shared/constants";
import { siteConfig } from "../../site.config";

import { SEARCH_PAGE_CACHE_SECONDS, isProduction, pageCacheRules, redisConfig } from "./build-env";

export const routeRulesConfig: NuxtConfig["routeRules"] = {
  ...(siteConfig.features.miniApi
    ? {
        "/api/mini/**": {
          cors: true,
        },
      }
    : {}),
  ...pageCacheRules,

  // 搜索页：结果随查询词变化，规则与其它页面不同（见 shared/constants 的 SEARCH_PAGE_ROUTES）
  //
  // - 边缘缓存：缓存键含完整 URL（q 进键）⇒ 每个关键词一份。写库后无法枚举 q 精确失效，
  //   只能靠短 TTL 收敛（build.searchCacheSeconds，默认 60 秒）。
  //   实际下发的头由 server/plugins/cache-control.ts 统一改写（这里只是兜底值）。
  // - 源站缓存：**只在配了 Redis 时挂**。文件驱动（.nitro/cache）不支持 TTL，
  //   而 q 是自由输入 ⇒ 键空间无界 ⇒ 挂文件驱动会无限增长磁盘。
  //   TTL 对齐站内搜索的短缓存（默认 5 分钟）：写库也会清掉这类键，这里只是兜底上界。
  "/search": {
    ...(isProduction
      ? {
          ...(redisConfig ? { cache: { maxAge: SEARCH_PAGE_CACHE_SECONDS, base: "redis" } } : {}),
          headers: { "Cache-Control": `public, max-age=0, s-maxage=${siteConfig.build.searchCacheSeconds}` },
        }
      : {}),
  },

  // Feed（RSS）：5 分钟缓存，防订阅器轮询每次全表扫 content 大字段；
  // 新文章上线最多延迟 5 分钟出现在订阅端，可接受
  // 开发环境不挂缓存：本地改完要立刻看到（与 server/utils/cache/store.ts 同口径）
  "/feed/**": {
    ...(isProduction
      ? {
          cache: { maxAge: 300, base: redisConfig ? "redis" : "cache" },
          headers: { "Cache-Control": "public, max-age=300, s-maxage=300" },
        }
      : {}),
  },

  // 热力图聚合（全量文章+已审核评论按天聚合）：60s 缓存，
  // query 进缓存键，分类/标签筛选组合各自独立；数据滞后 ≤1 分钟可接受
  "/api/heatmap": {
    ...(isProduction
      ? {
          cache: { maxAge: 60, base: redisConfig ? "redis" : "cache" },
          headers: { "Cache-Control": "public, max-age=60, s-maxage=60" },
        }
      : {}),
  },

  // 变化很少的公开接口：加源站缓存，配合 ETag → 边缘预刷新回源验证只命中缓存（几毫秒），
  // 不必每次跑 DB。刻意只列「读公开数据、变化很少」的接口：
  // 列表类/计数类（home-data、comments、likes/counts…）变化快，不进缓存，避免前台看到滞后数据。
  // Redis 与文件两种后端都要挂：否则配了 Redis 时这些接口没有源站缓存，边缘预刷新会直接打 DB。
  ...(isProduction
    ? Object.fromEntries(PUBLIC_STATIC_API_ROUTES.map(path => [path, { cache: { maxAge: 60, base: redisConfig ? "redis" : "cache" } }]))
    : {}),

  // 登录页面禁用 SSR，避免 hydration 不匹配；登录页绝不能进 CDN 缓存
  "/login": {
    ssr: false,
    ...(isProduction ? { headers: { "Cache-Control": "no-store" } } : {}),
  },

  // 管理后台：禁用ISR，保持实时数据；后台绝不能进 CDN 缓存
  "/admin/**": {
    isr: false,
    ssr: true,
    ...(isProduction ? { headers: { "Cache-Control": "no-store" } } : {}),
  },

  // 认证与后台接口同理：带用户态，绝不能进边缘缓存
  "/api/auth/**": {
    ...(isProduction ? { headers: { "Cache-Control": "no-store" } } : {}),
  },
  "/api/admin/**": {
    ...(isProduction ? { headers: { "Cache-Control": "no-store" } } : {}),
  },

  // 动态/与访客相关的接口：源站显式 no-store，不依赖边缘控制台规则兜底
  // （/api/contents/likes/** 的 liked 按访客指纹算；/api/comments 实时；/api/check-link 实时探测）
  "/api/comments": {
    ...(isProduction ? { headers: { "Cache-Control": "no-store" } } : {}),
  },
  "/api/check-link": {
    ...(isProduction ? { headers: { "Cache-Control": "no-store" } } : {}),
  },
  "/api/contents/likes/**": {
    ...(isProduction ? { headers: { "Cache-Control": "no-store" } } : {}),
  },
  // 站主状态与桌面助手接口：实时且带设备态，绝不能进边缘缓存
  "/api/owner/**": {
    ...(isProduction ? { headers: { "Cache-Control": "no-store" } } : {}),
  },
  "/api/agent/**": {
    ...(isProduction ? { headers: { "Cache-Control": "no-store" } } : {}),
  },
  ...(isProduction && siteConfig.site.cdnUrl && siteConfig.site.cdnUrl.startsWith("http")
    ? {
        "/favicon.ico": {
          redirect: {
            to: `${siteConfig.site.cdnUrl}/favicon.ico`,
            statusCode: 301,
          },
        },
        "/manifest.webmanifest": {
          redirect: {
            to: `${siteConfig.site.cdnUrl}/manifest.webmanifest`,
            statusCode: 301,
          },
        },
        "/imgs/**": {
          redirect: {
            to: `${siteConfig.site.cdnUrl}/imgs/**`,
            statusCode: 301,
          },
        },
        "/skills/**": {
          redirect: {
            to: `${siteConfig.site.cdnUrl}/skills/**`,
            statusCode: 301,
          },
        },
        "/icons/**": {
          redirect: {
            to: `${siteConfig.site.cdnUrl}/icons/**`,
            statusCode: 301,
          },
        },
        "/fonts/**": {
          redirect: {
            to: `${siteConfig.site.cdnUrl}/fonts/**`,
            statusCode: 301,
          },
        },
        "/emojis/**": {
          redirect: {
            to: `${siteConfig.site.cdnUrl}/emojis/**`,
            statusCode: 301,
          },
        },
        "/uploads/**": {
          redirect: {
            to: `${siteConfig.site.cdnUrl}/uploads/**`,
            statusCode: 301,
          },
        },
      }
    : {}),

  // ========== 全局安全头配置 ==========
  "/**": {
    headers: isProduction
      ? {
          "X-Frame-Options": "DENY",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "strict-origin-when-cross-origin",
          "Permissions-Policy": "geolocation=(), microphone=(), camera=(), payment=(), usb=(), magnetometer=(), gyroscope=()",
          "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
          "X-XSS-Protection": "1; mode=block",
        }
      : {
          "X-Frame-Options": "SAMEORIGIN",
          "X-Content-Type-Options": "nosniff",
        },
  },
};
