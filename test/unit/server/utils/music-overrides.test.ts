/**
 * 音乐换源映射：解析容错 + 读取缓存
 *
 *  1) 正常 JSON → 原样解析
 *  2) 坏 JSON / 非对象 / 数组 → 退回空映射（不能让播放器挂掉）
 *  3) 缺 server 或 url_id 的条目 → 跳过
 *  4) getMusicOverrides 在没有映射文件时返回空对象而不是抛错
 */
import { describe, expect, test } from "bun:test";

import { getMusicOverrides, parseOverrides, resetMusicOverridesCache } from "#server/utils/music-overrides";

describe("音乐换源映射解析", () => {
  test("正常 JSON 原样解析", () => {
    const map = parseOverrides(
      JSON.stringify({
        "477844082": { server: "kugou", url_id: "7b1ff275fd73a3604c6609d58b6aa8ca", name: "风屿 - 闫东炜" },
      }),
    );
    expect(map["477844082"]).toEqual({
      server: "kugou",
      url_id: "7b1ff275fd73a3604c6609d58b6aa8ca",
      name: "风屿 - 闫东炜",
    });
  });

  test("坏 JSON / 非对象 / 数组都退回空映射", () => {
    expect(parseOverrides("{ 不是 json")).toEqual({});
    expect(parseOverrides("null")).toEqual({});
    expect(parseOverrides("[]")).toEqual({});
    expect(parseOverrides("123")).toEqual({});
  });

  test("缺 server 或 url_id 的条目被跳过", () => {
    const map = parseOverrides(
      JSON.stringify({
        good: { server: "kugou", url_id: "abc" },
        noUrl: { server: "kugou" },
        noServer: { url_id: "abc" },
        notObject: "nope",
      }),
    );
    expect(Object.keys(map)).toEqual(["good"]);
  });

  test("name 不是字符串时忽略该字段", () => {
    const map = parseOverrides(JSON.stringify({ a: { server: "kugou", url_id: "x", name: 123 } }));
    expect(map.a?.name).toBeUndefined();
  });
});

describe("音乐换源映射读取", () => {
  test("读取不会抛错（有文件读文件，没文件给空映射）", () => {
    resetMusicOverridesCache();
    const map = getMusicOverrides();
    expect(map === null || typeof map === "object").toBe(true);
  });
});
