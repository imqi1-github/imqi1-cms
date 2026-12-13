import { describe, expect, test } from "bun:test";

import { formatVisitorText, REALTIME_CITY_LIMIT } from "#shared/realtime";

describe("formatVisitorText", () => {
  test("多城市 → 同城多人标 x人数，后接「等 x 人在线」", () => {
    expect(
      formatVisitorText({
        total: 5,
        cities: [
          { name: "成都", count: 2 },
          { name: "北京", count: 1 },
        ],
      }),
    ).toBe("成都x2，北京等5人在线");
  });

  test("同城超过两人 → 人数跟随城市名", () => {
    expect(
      formatVisitorText({
        total: 4,
        cities: [
          { name: "北京", count: 3 },
          { name: "上海", count: 1 },
        ],
      }),
    ).toBe("北京x3，上海等4人在线");
  });

  test("只有一个城市 → 不出现「等」", () => {
    expect(formatVisitorText({ total: 3, cities: [{ name: "成都", count: 3 }] })).toBe("成都3人在线");
  });

  test("只有一座城市但人数对不上 → 保留「等」", () => {
    expect(formatVisitorText({ total: 3, cities: [{ name: "成都", count: 2 }] })).toBe("成都x2等3人在线");
  });

  test("城市未知但有人在线 → 只显示总人数", () => {
    expect(formatVisitorText({ total: 2, cities: [] })).toBe("2人在线");
  });

  test("0 人 → 暂无访客在线", () => {
    expect(formatVisitorText({ total: 0, cities: [] })).toBe("暂无访客在线");
  });

  test("负数按 0 处理", () => {
    expect(formatVisitorText({ total: -1, cities: [] })).toBe("暂无访客在线");
  });

  test("空城市名被过滤", () => {
    expect(
      formatVisitorText({
        total: 4,
        cities: [
          { name: "", count: 2 },
          { name: "上海", count: 2 },
        ],
      }),
    ).toBe("上海x2等4人在线");
  });

  test("城市展示上限为 3", () => {
    expect(REALTIME_CITY_LIMIT).toBe(3);
  });
});
