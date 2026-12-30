import { readFileSync } from "node:fs";

import { describe, expect, test } from "bun:test";

import { PAGE_TILES_TIMING, PAGE_TILES_WORKER_SOURCE } from "~/utils/pageTilesWorker";

const pageTiles = readFileSync("app/components/PageTiles.vue", "utf8");
const app = readFileSync("app/app.vue", "utf8");
const footer = readFileSync("app/components/site/SiteFooter.vue", "utf8");
const motionPrefs = readFileSync("app/composables/useMotionPrefs.ts", "utf8");

describe("页面转场竞态不变式", () => {
  test("PageTiles 每次相位切换都递增 runId，idle 也能作废旧消息", () => {
    const applyPhase = pageTiles.slice(pageTiles.indexOf("function applyPhase"), pageTiles.indexOf("const onResize"));
    expect(applyPhase.indexOf("runId += 1")).toBeGreaterThan(-1);
    expect(applyPhase.indexOf("runId += 1")).toBeLessThan(applyPhase.indexOf('phase === "idle"'));
    expect(pageTiles).toMatch(/if \(!data \|\| data\.run !== runId\) return;/);
    expect(pageTiles).toMatch(/function emitOpaque[\s\S]*props\.phase !== "cover"/);
    expect(pageTiles).toMatch(/function emitPhaseDone[\s\S]*props\.phase !== phase/);
    expect(pageTiles).toMatch(/if \(unmounted \|\| phase === "idle" \|\| props\.phase !== phase \|\| runId !== run\) return;/);
  });

  test("cover/reveal 动画时长不变，opaque 只用于提前放行导航", () => {
    expect(PAGE_TILES_TIMING.coverMs).toBe(300);
    expect(PAGE_TILES_TIMING.revealMs).toBe(600);
    expect(PAGE_TILES_TIMING.coverOpaqueProgress).toBeLessThan(PAGE_TILES_TIMING.coverProgress);
    expect(PAGE_TILES_WORKER_SOURCE).toMatch(/type: "opaque"[\s\S]*type: "covered"/);
  });

  test("app.vue 用导航 token 约束瓦片放行、page:finish 与 reveal", () => {
    expect(app).toMatch(/function waitForTilesOpaque\(token: symbol\)/);
    expect(app).toMatch(/function revealTileTransition\(token: symbol\)/);
    expect(app).toMatch(/pageComponentTokens\.set\(Component, token\)/);
    expect(app).toMatch(/if \(!token \|\| token !== pendingNavToken\) return;/);
    expect(app).toMatch(
      /if \(pendingNavToken === token && tilesPhase\.value === "cover"\) \{\s*tilesOpaque = true;\s*tilesCovered = true;\s*\}/,
    );
    expect(app).not.toMatch(/scheduleRevealWhenCalm|REVEAL_CALM/);
  });

  test("app.vue 丢弃 idle/reveal 之后的过期瓦片事件", () => {
    expect(app).toMatch(/function onTilesOpaque\(\) \{\s*if \(tilesPhase\.value !== "cover"\) return;/);
    expect(app).toMatch(/function onTilesCovered\(\) \{\s*if \(tilesPhase\.value !== "cover"\) return;/);
    expect(app).toMatch(/function onTilesFinished\(\) \{\s*if \(tilesPhase\.value !== "reveal"\) return;/);
  });

  test("SiteFooter 圆环节点挂载后回填最新连续进度", () => {
    expect(footer).toMatch(/let continuousProgress = 0;/);
    expect(footer).toMatch(/watch\(\s*progressCircle,[\s\S]*--scroll-progress[\s\S]*flush: "post"/);
    expect(footer).toMatch(/continuousProgress = percent;/);
  });

  test("useMotionPrefs 在水合挂载后才读取系统动效偏好", () => {
    expect(motionPrefs).toMatch(/const reduced = ref\(false\);/);
    expect(motionPrefs).toMatch(/onMounted\(\(\) => \{\s*reduced\.value = window\.matchMedia/);
    expect(motionPrefs).not.toMatch(/if \(import\.meta\.client\)/);
  });
});
