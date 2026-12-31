import { describe, expect, test } from "bun:test";

import { GLOW_FALLBACK, GLOW_ON_GRAY, GLOW_ON_WHITE, neutralGlow } from "~/utils/imageColor";

describe("neutralGlow(灰阶图光色)", () => {
  test("偏白(平均亮度 ≥ 0.85):浅灰光,白底上可辨", () => {
    expect(neutralGlow(1)).toEqual(GLOW_ON_WHITE);
    expect(neutralGlow(0.85)).toEqual(GLOW_ON_WHITE);
  });

  test("偏灰(平均亮度 < 0.85):白光", () => {
    expect(neutralGlow(0.84)).toEqual(GLOW_ON_GRAY);
    expect(neutralGlow(0.5)).toEqual(GLOW_ON_GRAY);
    expect(neutralGlow(0)).toEqual(GLOW_ON_GRAY);
  });

  test("三档光色互不相同且浅灰比白暗、比兜底灰亮", () => {
    expect(GLOW_ON_WHITE).not.toEqual(GLOW_ON_GRAY);
    expect(GLOW_ON_WHITE).not.toEqual(GLOW_FALLBACK);
    expect(GLOW_ON_WHITE[0]).toBeLessThan(GLOW_ON_GRAY[0]);
    expect(GLOW_ON_WHITE[0]).toBeGreaterThan(GLOW_FALLBACK[0]);
  });
});
