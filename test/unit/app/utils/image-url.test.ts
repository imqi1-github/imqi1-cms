import { describe, expect, test } from "bun:test";

import { optimizedImageUrl, responsiveImageSrcSet } from "~/utils/image-url";

const CDN_WEBP = "https://cdn.imqi1.com/uploads/2026/09/2026-09-08-demo.webp";
const CDN_PNG = "https://cdn.imqi1.com/imgs/links-cover.png";
const CDN_JPG = "https://cdn.imqi1.com/imgs/miniprogram.jpg";

describe("optimizedImageUrl", () => {
  test("CDN 位图按宽度转 WebP 并带质量参数", () => {
    expect(optimizedImageUrl(CDN_WEBP, 640)).toBe(
      "https://cdn.imqi1.com/uploads/2026/09/2026-09-08-demo.webp?imageMogr2/thumbnail/640x/format/webp/quality/75",
    );
    expect(optimizedImageUrl(CDN_PNG, 960, 85)).toBe(
      "https://cdn.imqi1.com/imgs/links-cover.png?imageMogr2/thumbnail/960x/format/webp/quality/85",
    );
    expect(optimizedImageUrl(CDN_JPG, 256, 90)).toBe(
      "https://cdn.imqi1.com/imgs/miniprogram.jpg?imageMogr2/thumbnail/256x/format/webp/quality/90",
    );
    expect(optimizedImageUrl(CDN_WEBP, 640.4)).toContain("/thumbnail/640x/");
    expect(optimizedImageUrl(CDN_WEBP, 640, 300)).toContain("/quality/100");
    expect(optimizedImageUrl(CDN_WEBP, 640, 0)).toContain("/quality/1");
  });

  test("非 CDN 图片、相对路径与空值原样返回", () => {
    expect(optimizedImageUrl("https://bu.dusays.com/avatar.png", 400)).toBe("https://bu.dusays.com/avatar.png");
    expect(optimizedImageUrl("/uploads/2026/09/a.jpg", 400)).toBe("/uploads/2026/09/a.jpg");
    expect(optimizedImageUrl("", 400)).toBe("");
    expect(optimizedImageUrl(null, 400)).toBe("");
    expect(optimizedImageUrl(undefined, 400)).toBe("");
  });

  test("实况照片 #live、GIF/SVG 与带查询串的地址不处理", () => {
    expect(optimizedImageUrl(`${CDN_JPG}#live`, 640)).toBe(`${CDN_JPG}#live`);
    expect(optimizedImageUrl("https://cdn.imqi1.com/emojis/a.gif", 640)).toBe("https://cdn.imqi1.com/emojis/a.gif");
    expect(optimizedImageUrl("https://cdn.imqi1.com/imgs/imqi1.svg", 640)).toBe("https://cdn.imqi1.com/imgs/imqi1.svg");
    expect(optimizedImageUrl(`${CDN_WEBP}?x=1`, 640)).toBe(`${CDN_WEBP}?x=1`);
    expect(optimizedImageUrl(CDN_WEBP, 0)).toBe(CDN_WEBP);
  });
});

describe("responsiveImageSrcSet", () => {
  test("生成多宽度候选", () => {
    expect(responsiveImageSrcSet(CDN_WEBP, [400, 800])).toBe(
      [
        "https://cdn.imqi1.com/uploads/2026/09/2026-09-08-demo.webp?imageMogr2/thumbnail/400x/format/webp/quality/75 400w",
        "https://cdn.imqi1.com/uploads/2026/09/2026-09-08-demo.webp?imageMogr2/thumbnail/800x/format/webp/quality/75 800w",
      ].join(", "),
    );
  });

  test("不可处理的地址返回空串", () => {
    expect(responsiveImageSrcSet("https://example.com/a.jpg")).toBe("");
    expect(responsiveImageSrcSet(`${CDN_JPG}#live`)).toBe("");
    expect(responsiveImageSrcSet("")).toBe("");
  });
});
