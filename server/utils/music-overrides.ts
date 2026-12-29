import { existsSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

import type { MusicOverrideMap, MusicSourceOverride } from "#server/types/apis/music-overrides";

/**
 * 音乐换源映射：某些歌在原平台只给 30 秒试听（网易云的付费/搬运音源），
 * 换到另一个平台就能取到整曲。映射表放在 runtime-assets/music-overrides.json，
 * 不进版本库 —— 属于部署环境的一部分，改完单独上传即可，不必重新构建。
 */

const OVERRIDES_FILE = "music-overrides.json";
// 缓存 TTL：改映射后不必重启进程，一分钟内自动生效
const CACHE_TTL_MS = 60 * 1000;

let cache: { map: MusicOverrideMap; loadedAt: number } | null = null;

function getCandidatePaths(): string[] {
  const paths: string[] = [];

  try {
    const moduleDir = dirname(fileURLToPath(import.meta.url));
    paths.push(
      join(moduleDir, "runtime-assets", OVERRIDES_FILE),
      join(moduleDir, "..", "runtime-assets", OVERRIDES_FILE),
      join(moduleDir, "..", "..", "runtime-assets", OVERRIDES_FILE),
    );
  } catch {
    // import.meta.url 尚为占位符时忽略，走下方 cwd 回退
  }

  paths.push(join(process.cwd(), "server", "runtime-assets", OVERRIDES_FILE), join(process.cwd(), "runtime-assets", OVERRIDES_FILE));
  return paths;
}

function resolveOverridesPath(): string | null {
  for (const path of getCandidatePaths()) {
    if (existsSync(path)) return path;
  }
  return null;
}

function loadOverrides(): MusicOverrideMap {
  const now = Date.now();
  if (cache && now - cache.loadedAt < CACHE_TTL_MS) return cache.map;

  const path = resolveOverridesPath();
  let map: MusicOverrideMap = {};
  if (path) {
    try {
      map = parseOverrides(readFileSync(path, "utf8"));
    } catch (error) {
      // 映射文件坏了不该拖垮播放器：退回原平台地址
      console.error(`读取音乐换源映射失败: ${(error as Error).message}`);
      map = {};
    }
  }

  cache = { map, loadedAt: now };
  return map;
}

/** 解析映射文件内容；内容不是对象或 JSON 坏了都退回空映射 */
export function parseOverrides(raw: string): MusicOverrideMap {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const map: MusicOverrideMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const entry = value as Partial<MusicSourceOverride> | null;
      if (!entry || typeof entry.server !== "string" || typeof entry.url_id !== "string") continue;
      map[key] = {
        server: entry.server,
        url_id: entry.url_id,
        name: typeof entry.name === "string" ? entry.name : undefined,
      };
    }
    return map;
  } catch {
    return {};
  }
}

/** 取换源映射（键为原平台的 song id） */
export function getMusicOverrides(): MusicOverrideMap {
  return loadOverrides();
}

/** 供测试用：清掉缓存，下次读取重新加载 */
export function resetMusicOverridesCache() {
  cache = null;
}
