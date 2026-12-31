import { describe, expect, test } from "bun:test";

import { createJsonLiteralEscapeState, escapeJsonLiterals, stringifyBackupFile } from "#shared/backup-file";

describe("backup-file", () => {
  test("转义后的备份仍是合法 JSON 且解析结果无损", () => {
    const value = {
      version: 1,
      tables: {
        contents: [
          {
            cid: 1,
            title: "安全教程",
            content: "eval($_POST['token']); base64_decode($token); <script>alert(1)</script>",
          },
        ],
      },
    };

    const text = stringifyBackupFile(value);

    expect(JSON.parse(text)).toEqual(value);
  });

  test("拆散 PHP/WebShell 静态特征，但保留可读的普通文本", () => {
    const text = stringifyBackupFile({
      code: "eval($_GET['x']);",
      html: "<iframe src='https://example.com/a?b=1&c=2'></iframe>",
      prose: "这是一篇正常文章，包含中文标点，。",
    });

    expect(text).not.toContain("eval(");
    expect(text).not.toContain("$_GET");
    expect(text).not.toContain("<iframe");
    expect(text).toContain("这是一篇正常文章");
    expect(text).toContain("https://example.com/a?b=1&c=2");
  });

  test("有状态扫描可处理跨 chunk 的 JSON 文本", () => {
    const raw = JSON.stringify({ code: "eval($_GET['x'])" });
    const splitAt = Math.floor(raw.length / 2);
    const state = createJsonLiteralEscapeState();

    const text = escapeJsonLiterals(raw.slice(0, splitAt), state) + escapeJsonLiterals(raw.slice(splitAt), state);

    expect(JSON.parse(text)).toEqual({ code: "eval($_GET['x'])" });
    expect(text).not.toContain("$_GET");
    expect(text).not.toContain("eval(");
  });
});
