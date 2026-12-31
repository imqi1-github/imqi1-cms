import { buildHash, isProduction, redisConfig } from "./config/nuxt/build-env";
import { appConfig } from "./config/nuxt/app";
import { hooksConfig } from "./config/nuxt/hooks";
import { iconConfig } from "./config/nuxt/icon";
import { nitroConfig } from "./config/nuxt/nitro";
import { pwaConfig } from "./config/nuxt/pwa";
import { routeRulesConfig } from "./config/nuxt/route-rules";
import { viteConfig } from "./config/nuxt/vite";
import { siteConfig } from "./site.config";

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },
  rootDir: ".",

  // 构建时跳过类型检查（已有独立的 vue-tsc 检查流程）
  typescript: {
    typeCheck: false,
  },

  // 禁用开发环境的ISR payload缓存（避免目录错误）
  experimental: {
    payloadExtraction: false,
  },

  // 禁用 sourcemap 以减少构建时间和内存占用
  sourcemap: false,

  // devServer: {
  //   port: 3000,
  // },

  runtimeConfig: {
    redis: redisConfig ?? { host: "", port: 0, db: 0, lazyConnect: false },
    amapUseServerProxy: isProduction && siteConfig.features.amap.proxy,
    mcpEnabled: siteConfig.features.mcp,
    buildHash: buildHash,
    public: {},
  },

  modules: ["shadcn-nuxt", "@nuxt/icon", "@nuxtjs/color-mode", "@vite-pwa/nuxt", "@nuxt/eslint"],

  icon: iconConfig,

  colorMode: {
    classSuffix: "",
    fallback: "light",
    storageKey: "theme",
  },

  shadcn: {
    prefix: "",
    componentDir: "./app/components/ui",
  },

  pwa: pwaConfig,

  app: appConfig,

  css: ["~/assets/css/main.css"],

  postcss: {
    plugins: {
      "@tailwindcss/postcss": {},
      autoprefixer: {},
    },
  },

  vite: viteConfig,

  hooks: hooksConfig,

  nitro: nitroConfig,
  // 安全头配置（仅生产环境）
  routeRules: routeRulesConfig,
});
