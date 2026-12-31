import { describe, expect, test } from "bun:test";

import {
  IMPLEMENTED_SPECIAL_PAGE_SLUGS,
  isSpecialPageSlug,
  SPECIAL_PAGE_OPTIONS,
  SPECIAL_PAGE_SLUGS,
  type SpecialPageValue,
} from "#shared/special-pages";

describe("SPECIAL_PAGE_OPTIONS", () => {
  test("预设值唯一，且都在 SPECIAL_PAGE_SLUGS 内", () => {
    const values = SPECIAL_PAGE_OPTIONS.map(o => o.value);
    expect(new Set(values).size).toBe(values.length);
    for (const v of values) expect(SPECIAL_PAGE_SLUGS.has(v as SpecialPageValue)).toBe(true);
  });

  test("已实现集合与 options 的 implemented 标记一致，未实现的 custom 不在其中", () => {
    const implemented = SPECIAL_PAGE_OPTIONS.filter(o => o.implemented)
      .map(o => o.value)
      .sort();
    expect(implemented).toEqual(Array.from(IMPLEMENTED_SPECIAL_PAGE_SLUGS).sort() as typeof implemented);
    expect(implemented).not.toContain("custom");
  });
});

describe("SPECIAL_PAGE_SLUGS", () => {
  test("包含全部预设值(含未实现的 custom)", () => {
    expect([...SPECIAL_PAGE_SLUGS].sort()).toEqual(SPECIAL_PAGE_OPTIONS.map(o => o.value).sort());
  });
});

describe("IMPLEMENTED_SPECIAL_PAGE_SLUGS", () => {
  test("已实现集合是预设值的子集，不含 custom", () => {
    for (const v of IMPLEMENTED_SPECIAL_PAGE_SLUGS) expect(SPECIAL_PAGE_SLUGS.has(v as SpecialPageValue)).toBe(true);
    expect(IMPLEMENTED_SPECIAL_PAGE_SLUGS.has("custom")).toBe(false);
  });
});

describe("isSpecialPageSlug", () => {
  test("命中预设返回 true 且类型收窄为 SpecialPageValue", () => {
    const r: string = "messages";
    if (isSpecialPageSlug(r)) {
      // 编译期应能赋给 SpecialPageValue,这里只确认值相等
      const v: SpecialPageValue = r;
      expect(v).toBe("messages");
    } else {
      throw new Error("应当返回 true");
    }
  });

  test("包含未实现的 custom", () => {
    expect(isSpecialPageSlug("custom")).toBe(true);
  });

  test("非预设 slug 返回 false", () => {
    expect(isSpecialPageSlug("about")).toBe(false);
    expect(isSpecialPageSlug("")).toBe(false);
    expect(isSpecialPageSlug("Messages")).toBe(false); // 大小写敏感
  });
});
