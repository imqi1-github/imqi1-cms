import type { NuxtConfig } from "@nuxt/schema";

export const pwaConfig: NuxtConfig["pwa"] = {
  registerType: "prompt",
  devOptions: {
    enabled: false,
  },
  workbox: {
    globPatterns: ["favicon.ico", "fonts/font.css"],
    globIgnores: ["**/node_modules/**/*", "sw.js", "builds/**"],
    navigateFallback: null,
    inlineWorkboxRuntime: true,
    // 缓存静态资源
    runtimeCaching: [
      {
        urlPattern: /\.(?:css|js|mjs)$/,
        handler: "CacheFirst",
        options: {
          cacheName: "static-resources",
          cacheableResponse: {
            statuses: [0, 200],
          },
          expiration: {
            maxEntries: 100,
            maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
          },
        },
      },
      {
        urlPattern: /\.(?:png|jpg|jpeg|gif|svg|webp|ico|bmp)$/,
        handler: "CacheFirst",
        options: {
          cacheName: "images",
          cacheableResponse: {
            statuses: [0, 200],
          },
          expiration: {
            maxEntries: 200,
            maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
          },
        },
      },
      {
        urlPattern: /\.(?:mp4|webm|ogg|mov|avi)$/,
        handler: "CacheFirst",
        options: {
          cacheName: "videos",
          cacheableResponse: {
            statuses: [0, 200],
          },
          expiration: {
            maxEntries: 50,
            maxAgeSeconds: 60 * 60 * 24 * 365,
          },
        },
      },
      {
        urlPattern: /\.(?:mp3|wav|flac|aac)$/,
        handler: "CacheFirst",
        options: {
          cacheName: "audio",
          cacheableResponse: {
            statuses: [0, 200],
          },
          expiration: {
            maxEntries: 50,
            maxAgeSeconds: 60 * 60 * 24 * 365,
          },
        },
      },
      {
        urlPattern: /\.(?:woff|woff2|ttf|eot|otf)$/,
        handler: "CacheFirst",
        options: {
          cacheName: "fonts",
          cacheableResponse: {
            statuses: [0, 200],
          },
          expiration: {
            maxEntries: 50,
            maxAgeSeconds: 60 * 60 * 24 * 365,
          },
        },
      },
    ],
  },
};
