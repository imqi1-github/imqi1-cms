import { mkdirSync, copyFileSync, existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

import { runtimeAssetFiles } from "../config/nuxt/runtime-assets";

// 脚本可能从任意 cwd 运行（`bun run build` 若 cd 到子目录），用 __dirname 锚定项目根
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, "..");

// 运行时资源统一目录：打包后复制到 .output/server/runtime-assets/，便于部署时整体拷贝/挂载。
// 与 nuxt.config.ts 的 nitro compiled hook 共用 config/nuxt/runtime-assets.ts 的清单、幂等。
console.log("Copying runtime assets to build output...");

const targetDir = join(ROOT_DIR, ".output", "server", "runtime-assets");

const runtimeFiles = runtimeAssetFiles(ROOT_DIR).map(file => ({
  source: file.source,
  target: join(targetDir, file.fileName),
  label: file.label,
}));

mkdirSync(targetDir, { recursive: true });

for (const file of runtimeFiles) {
  if (!existsSync(file.source)) {
    console.warn(`⚠ ${file.label} not found: ${file.source}`);
    continue;
  }

  copyFileSync(file.source, file.target);
  console.log(`✓ Copied ${file.label} to ${file.target}`);
}
