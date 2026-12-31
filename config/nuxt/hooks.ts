import type { NuxtConfig } from "@nuxt/schema";
import { visualizer } from "rollup-plugin-visualizer";

import { siteConfig } from "../../site.config";

export const hooksConfig: NuxtConfig["hooks"] = {
  "vite:extendConfig"(config, { isClient }) {
    // Vite 8 弃用了 css.devSourcemap，Nuxt 的 vite-builder 仍按旧键写入；转成 dev.sourcemap.css 消掉弃用警告
    const css = config.css;
    if (css?.devSourcemap !== undefined) {
      const devSourcemap = css.devSourcemap;
      delete css.devSourcemap;
      const current = config.dev?.sourcemap;
      Object.assign(config, {
        dev: {
          ...config.dev,
          sourcemap: {
            ...(typeof current === "object" ? current : undefined),
            css: devSourcemap,
          },
        },
      });
    }
    if (!isClient || !siteConfig.build.statsHtml) return;
    // @ts-expect-error 手动为 config 插入 visualizer 插件
    config.plugins = config.plugins || [];
    config.plugins.push(
      visualizer({
        filename: "stats.html",
        template: "treemap",
        gzipSize: true,
        brotliSize: true,
        emitFile: false,
      }),
    );
  },
  "pages:resolved"(pages) {
    // routeRules 的 /favicon.ico、/manifest.webmanifest redirect 会被 Nuxt 自动补成 component-stub 页面路由，
    // 与 public/ 下同名静态资源冲突（NUXT_B4015）；这两个路径不走客户端路由，移除 stub 页即可
    const cdnRedirectPaths = new Set(["/favicon.ico", "/manifest.webmanifest"]);
    for (let i = pages.length - 1; i >= 0; i--) {
      const page = pages[i];
      if (page && page.file?.endsWith("component-stub.js") && cdnRedirectPaths.has(page.path)) {
        pages.splice(i, 1);
      }
    }
  },
  "pwa:beforeBuildServiceWorker"(options) {
    // @vite-pwa/nuxt 在 Nuxt 3.8+ 自动追加 builds/**/*.json，但 builds/ 已被 workbox.globIgnores 排除，
    // 会触发 workbox「glob 匹配不到文件」警告；构建清单不需 precache，从 globPatterns 里剔掉
    options.workbox.globPatterns = options.workbox.globPatterns?.filter(pattern => !pattern.includes("builds/"));
  },
};
