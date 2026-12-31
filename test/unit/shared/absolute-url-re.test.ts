import { describe, expect, test } from "bun:test";

import { ABSOLUTE_URL_RE } from "#shared/constants";

describe("ABSOLUTE_URL_RE", () => {
  test("绝对地址：http(s):// 与协议相对 //", () => {
    for (const v of ["https://cdn.imqi1.com/a.js", "http://x.y/z", "//cdn.imqi1.com/img.png"]) expect(ABSOLUTE_URL_RE.test(v)).toBe(true);
  });
  test("站内路径与其它前缀不算绝对地址", () => {
    for (const v of ["/static/a.js", "static/a.js", "cdn.imqi1.com/a.js", "data:image/png;base64,xx", "blob:https://x"])
      expect(ABSOLUTE_URL_RE.test(v)).toBe(false);
  });
});
