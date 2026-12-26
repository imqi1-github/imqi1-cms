import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { mock } from "bun:test";

import { findRepoRoot } from "#test/helpers/find-repo-root";

const ROOT = findRepoRoot(import.meta.dirname);
const TMP_DIR = join(ROOT, "test", ".tmp");

// A: 盘上 bun 不触发 Bun.plugin 的 onLoad ⇒ 改写副本落 test/.tmp/ 载入后即删,再 mock 顶替原 specifier(要求被测模块无相对导入)
export async function mockMetaSwitchedModule(
  specifier: string,
  modulePath: string,
  replacements: Record<string, string>,
): Promise<void> {
  let src = readFileSync(join(ROOT, modulePath), "utf8");
  for (const [from, to] of Object.entries(replacements)) src = src.replaceAll(from, to);

  const file = join(TMP_DIR, `${modulePath.replace(/[\\/]/g, "__").replace(/\.ts$/, "")}.switched.ts`);
  mkdirSync(TMP_DIR, { recursive: true });
  writeFileSync(file, src);
  try {
    const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
    mock.module(specifier, () => mod);
  } finally {
    rmSync(file, { force: true });
  }
}
