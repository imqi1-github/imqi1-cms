import { describe, expect, test } from "bun:test";

import { formatCommentLocation } from "#shared/comment-location";

describe("shared/comment-location", () => {
  test("典型国内 IP:取城市并剥行政后缀", () => {
    expect(formatCommentLocation("中国-辽宁-沈阳-沈河区")).toBe("沈阳");
    expect(formatCommentLocation("中国-广西-南宁市-青秀区")).toBe("南宁");
    expect(formatCommentLocation("中国-北京-北京市-朝阳区")).toBe("北京");
  });

  test("只有省份时取省份;自治区剥成短名", () => {
    expect(formatCommentLocation("中国-海南")).toBe("海南");
    expect(formatCommentLocation("中国-内蒙古自治区")).toBe("内蒙古");
  });

  test("港澳:特别行政区先于普通「区」后缀处理,不剥成「特别行政」", () => {
    expect(formatCommentLocation("中国-香港特别行政区")).toBe("香港特区");
    expect(formatCommentLocation("中国-香港")).toBe("香港");
    expect(formatCommentLocation("香港特区")).toBe("香港特区");
  });

  test("境外 IP 同样取城市;国家级保底", () => {
    expect(formatCommentLocation("美国-加利福尼亚-洛杉矶")).toBe("加利福尼亚"); // 固定取第 2 段（境外即州/一级区划）
    expect(formatCommentLocation("日本")).toBe("日本");
    expect(formatCommentLocation("中国")).toBe("中国");
  });

  test("空值 → 空串", () => {
    expect(formatCommentLocation("")).toBe("");
  });
});
