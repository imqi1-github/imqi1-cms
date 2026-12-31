import { join } from "node:path";

/** 运行时资源清单：nitro compiled hook 与 postbuild 的 copy-data 共用，目标都是 .output/server/runtime-assets */
export function runtimeAssetFiles(root: string): { source: string; fileName: string; label: string }[] {
  const assetsDir = join(root, "server", "runtime-assets");
  return [
    { source: join(assetsDir, "qqwry.ipdb"), fileName: "qqwry.ipdb", label: "qqwry.ipdb database" },
    { source: join(assetsDir, "DejaVuSans.ttf"), fileName: "DejaVuSans.ttf", label: "captcha font" },
    { source: join(root, "node_modules", "svg2png-wasm", "svg2png_wasm_bg.wasm"), fileName: "svg2png_wasm_bg.wasm", label: "svg2png WASM" },
    { source: join(root, "app", "assets", "emojis.json"), fileName: "emojis.json", label: "emojis.json (mail emoji)" },
  ];
}
