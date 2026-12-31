import type { NuxtConfig } from "@nuxt/schema";

import { siteConfig } from "../../site.config";

import { isProduction, cdnURL, publicCdnAsset } from "./build-env";

export const appConfig: NuxtConfig["app"] = {
  baseURL: "/",
  buildAssetsDir: isProduction ? "/" : "_nuxt/",
  cdnURL: cdnURL,
  head: {
    htmlAttrs: {
      lang: "zh-CN",
    },
    link: [
      {
        rel: "preconnect",
        href: siteConfig.site.cdnUrl,
      },
      {
        rel: "dns-prefetch",
        href: siteConfig.site.cdnUrl,
      },
      {
        rel: "alternate",
        type: "application/rss+xml",
        title: "RSS 订阅",
        href: "/feed",
      },
      {
        rel: "stylesheet",
        href: publicCdnAsset("/fonts/font.css"),
      },
      // 条件分支里的对象须保留字面量类型，否则整个数组的 rel 会被放宽成 string
      ...(isProduction
        ? [
            {
              rel: "manifest",
              href: publicCdnAsset("/manifest.webmanifest"),
            } as const,
          ]
        : []),
      {
        rel: "icon",
        type: "image/x-icon",
        href: publicCdnAsset("/favicon.ico"),
      },
      {
        rel: "apple-touch-icon",
        sizes: "180x180",
        href: publicCdnAsset("/imgs/imqi1-144.png"),
      },
    ],
    meta: [
      {
        name: "author",
        content: siteConfig.site.name,
      },
      {
        property: "og:site_name",
        content: siteConfig.site.name,
      },
      {
        property: "og:image",
        content: publicCdnAsset(siteConfig.seo.ogImage),
      },
      {
        property: "og:locale",
        content: siteConfig.seo.ogLocale,
      },
      {
        name: "twitter:card",
        content: "summary_large_image",
      },
      {
        name: "twitter:image",
        content: publicCdnAsset(siteConfig.seo.ogImage),
      },
      {
        name: "twitter:site",
        content: siteConfig.seo.twitterSite,
      },
      {
        name: "theme-color",
        content: "#f9fafb",
      },
      {
        name: "mobile-web-app-capable",
        content: "yes",
      },
      {
        name: "apple-mobile-web-app-status-bar-style",
        content: "default",
      },
      {
        name: "robots",
        content: "index, follow",
      },
      {
        name: "googlebot",
        content: "index, follow",
      },
    ],
    script: [
      {
        innerHTML: `
          (function() {
            try {
              var theme = localStorage.getItem('theme') || 'light';
              var isDark = theme === 'dark';
              var style = document.createElement('style');
              style.id = 'scrollbar-theme-init';
              var rootHide = 'html{scrollbar-width:none!important}html::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}';
              if (isDark) {
                style.textContent = rootHide + '*{scrollbar-width:thin!important;scrollbar-color:#475569 #1e293b!important}::-webkit-scrollbar{width:6px!important;height:6px!important}::-webkit-scrollbar-track{background-color:#1e293b!important}::-webkit-scrollbar-thumb{background-color:#475569!important;border-radius:3px!important}::-webkit-scrollbar-thumb:hover{background-color:#64748b!important}';
              } else {
                style.textContent = rootHide + '*{scrollbar-width:thin!important;scrollbar-color:#cbd5e1 #f9fafb!important}::-webkit-scrollbar{width:6px!important;height:6px!important}::-webkit-scrollbar-track{background-color:#f9fafb!important}::-webkit-scrollbar-thumb{background-color:#cbd5e1!important;border-radius:3px!important}::-webkit-scrollbar-thumb:hover{background-color:#94a3b8!important}';
              }
              document.head.appendChild(style);
            } catch (e) {}
          })();
        `,
        type: "text/javascript",
      },
    ],
  },
};
