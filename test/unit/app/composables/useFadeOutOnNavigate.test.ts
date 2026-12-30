import { describe, expect, test } from "bun:test";

import { useFadeOutOnNavigate } from "~/composables/useFadeOutOnNavigate";

// 切页时机（瓦片盖满 / 旧页淡出完成）由 app.vue 路由守卫控制，本 composable 恒立即 resolve。

describe("useFadeOutOnNavigate", () => {
  test("非客户端(测试/SSR)→ 立即 resolve,不应挂起 fadeDuration", async () => {
    const start = Date.now();
    const p = useFadeOutOnNavigate();
    expect(p).toBeInstanceOf(Promise);
    await p;
    const elapsed = Date.now() - start;
    // siteConfig.pages.transition.fadeDuration 默认 200ms;远小于此阈值说明没等
    expect(elapsed).toBeLessThan(50);
  });

  test("调用稳定:连续调用多次都立即 resolve(无内部副作用)", async () => {
    for (let i = 0; i < 5; i++) {
      const start = Date.now();
      await useFadeOutOnNavigate();
      expect(Date.now() - start).toBeLessThan(50);
    }
  });
});
