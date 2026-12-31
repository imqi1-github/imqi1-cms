import type { NuxtConfig } from "@nuxt/schema";

import { siteConfig } from "../../site.config";

import { nitroIgnore, redisConfig } from "./build-env";

export const nitroConfig: NuxtConfig["nitro"] = {
  preset: "node-server",
  compressPublicAssets: siteConfig.build.brotliCompression,
  timing: false,
  ignore: nitroIgnore,
  experimental: {
    openAPI: false,
    // 站主状态与在线访客共用 /api/realtime 一条 WebSocket，见 server/routes/api/realtime.ts
    websocket: true,
  },
  storage: {
    // Nuxt 的 payload 缓存用 URL 做键，unstorage normalizeKey 会在 ? 处截断：
    // 根路径带查询串（/?utm=…）得到空键，fs 驱动会去 open 目录本身 → EISDIR 500。
    // 换成 memory 驱动即可（内存键允许空串），不影响页面缓存。
    "cache:nuxt:payload": { driver: "memory" },
    redis: redisConfig
      ? {
          driver: "redis",
          ...redisConfig,
        }
      : undefined,
    cache: redisConfig
      ? {
          driver: "redis",
          ...redisConfig,
        }
      : {
          driver: "fs",
          base: "./.nitro/cache",
        },
    fs: {
      driver: "fs",
      base: "./.data/storage",
    },
  },
  hooks: {
    compiled: async () => {
      const { mkdirSync, copyFileSync, existsSync, cpSync, readdirSync } = await import("fs");
      const { join } = await import("path");
      const assetsDir = join(process.cwd(), "server", "runtime-assets");
      const targetDir = join(process.cwd(), ".output", "server", "runtime-assets");
      const runtimeFiles = [
        {
          source: join(assetsDir, "qqwry.ipdb"),
          target: join(targetDir, "qqwry.ipdb"),
          label: "qqwry.ipdb database",
        },
        {
          source: join(assetsDir, "DejaVuSans.ttf"),
          target: join(targetDir, "DejaVuSans.ttf"),
          label: "captcha font",
        },
        {
          source: join(process.cwd(), "node_modules", "svg2png-wasm", "svg2png_wasm_bg.wasm"),
          target: join(targetDir, "svg2png_wasm_bg.wasm"),
          label: "svg2png WASM",
        },
        {
          source: join(process.cwd(), "app", "assets", "emojis.json"),
          target: join(targetDir, "emojis.json"),
          label: "emojis.json (mail emoji)",
        },
      ];
      mkdirSync(targetDir, { recursive: true });
      for (const file of runtimeFiles) {
        if (!existsSync(file.source)) {
          console.warn(`⚠ ${file.label} not found: ${file.source}`);
          continue;
        }
        copyFileSync(file.source, file.target);
        console.log(`✓ Copied ${file.label} to .output/server/runtime-assets/`);
      }

      // nft 偶尔漏拷 runtime 依赖(动态 import / polyfill / driver-adapter)。
      // 上传 .output/server/ 到生产后,Nitro 进程用 .output/server/node_modules/<pkg>
      // 解析这些包;一旦漏,生产即报 ERR_MODULE_NOT_FOUND。
      // 这里硬列白名单,nft 没拷就从根 node_modules 补拷;不依赖 nft 行为。
      const runtimeNodeModules = join(process.cwd(), ".output", "server", "node_modules");
      // WHY: 这些包的 transitive(@prisma/adapter-pg / pg / node-fetch / isomorphic-dompurify)
      // nft 经常漏拷(动态 require / 间接 import)。每次发版前遇到新的就追加进此处。
      // 同样:Dockerfile 的 `COPY --from=builder /app/node_modules/undici ...` 也是同一处理。
      const mustHaveDeps = [
        { pkg: "undici", label: "isomorphic-dompurify / fetch polyfill" },
        { pkg: "whatwg-url", label: "node-fetch / undici transitive" },
        { pkg: "postgres-array", label: "@prisma/adapter-pg deps" },
        { pkg: "postgres-bytea", label: "pg-types deps" },
        { pkg: "postgres-date", label: "pg-types deps" },
        { pkg: "postgres-interval", label: "pg-types deps" },
      ];
      mkdirSync(runtimeNodeModules, { recursive: true });
      for (const { pkg, label } of mustHaveDeps) {
        const dest = join(runtimeNodeModules, pkg);
        if (existsSync(join(dest, "package.json"))) continue;
        const src = join(process.cwd(), "node_modules", pkg);
        if (!existsSync(join(src, "package.json"))) {
          console.warn(`⚠ 根 node_modules 也缺 ${pkg}(${label}),跳过`);
          continue;
        }
        cpSync(src, dest, { recursive: true });
        console.log(`✓ nft 漏拷 → 补拷 ${pkg}(${label})到 .output/server/node_modules/`);
      }

      // nft 把部分包软链到 .nitro/ 缓存目录,且不止顶层:markdown-it/node_modules/entities、
      // pg-types/node_modules/postgres-array 等嵌套位置也有(共 7+ 处)。
      // SFTP 上传到生产后软链指向本地 Windows 路径(如 /x/imqi1-cms/...),
      // 生产机无此路径 → 软链悬空 → ERR_MODULE_NOT_FOUND(/feed 500 就是 markdown-it 解析不到 entities)。
      // 这里递归扫 .output/server/node_modules/ 全树,把所有软链解成真实目录;
      // 解完再走进解出的目录继续扫(目标内部可能还有软链)。
      const { lstatSync, readlinkSync, rmSync } = await import("fs");
      const { dirname, resolve } = await import("path");
      const derefAll = (dir: string, depth = 0): void => {
        for (const ent of readdirSync(dir, { withFileTypes: true })) {
          const p = join(dir, ent.name);
          if (lstatSync(p).isSymbolicLink()) {
            // readlink 只给原始串：相对软链（如 ../foo）必须按链接所在目录解析，按 CWD 解会误判悬空
            const target = resolve(dirname(p), readlinkSync(p));
            if (!existsSync(target)) {
              console.warn(`⚠ 软链悬空 → ${p} -> ${target}`);
              continue;
            }
            rmSync(p, { recursive: true, force: true });
            cpSync(target, p, { recursive: true });
            console.log(`✓ 软链解实目录 ${p.replace(process.cwd(), "")} (→ ${target.split(/[\\/]/).pop()})`);
            // depth 只在解软链时递增：环必然经过软链边，普通目录层级不设限
            if (depth < 10) derefAll(p, depth + 1);
          } else if (ent.isDirectory()) {
            derefAll(p, depth);
          }
        }
      };
      derefAll(runtimeNodeModules);
    },
  },
};
