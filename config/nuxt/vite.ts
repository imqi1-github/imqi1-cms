import type { NuxtConfig } from "@nuxt/schema";

export const viteConfig: NuxtConfig["vite"] = {
  server: {
    watch: {
      ignored: ["**/node_modules/**", "**/.git/**", "**/.output/**"],
    },
  },
  optimizeDeps: {
    include: [
      "@vue/devtools-kit",
      "class-variance-authority",
      "@vueuse/core",
      "clsx",
      "reka-ui",
      "lucide-vue-next",
      "vue-sonner",
      "promise-polyfill",
      "smoothscroll", // CJS
      "floating-vue",
      "swiper",
      "swiper/modules",
      "isomorphic-dompurify",
      "@tiptap/vue-3",
      "@tiptap/core",
      "@tiptap/starter-kit",
      "tiptap-markdown",
      "ogl",
    ],
  },
  build: {
    sourcemap: false,
    // 使用 esbuild 进行压缩，比 terser 快 20-30 倍
    minify: "esbuild",
    // 减少转译开销
    target: "es2020",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/vue/") || id.includes("node_modules/@vue/runtime-")) return "vue";
          if (id.includes("node_modules/reka-ui") || id.includes("node_modules/lucide-vue-next") || id.includes("node_modules/vue-sonner"))
            return "ui";
          if (
            id.includes("node_modules/@vueuse/") ||
            id.includes("node_modules/clsx") ||
            id.includes("node_modules/class-variance-authority")
          )
            return "utils";
          if (id.includes("node_modules/swiper")) return "media";
        },
      },
      // 忽略循环依赖警告以减少日志输出
      onwarn(warning, warn) {
        if (warning.code === "CIRCULAR_DEPENDENCY") return;
        warn(warning);
      },
    },
    chunkSizeWarningLimit: 1000,
  },
};
