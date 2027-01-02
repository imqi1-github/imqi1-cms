import "#test/helpers/nitro-globals";

import { beforeEach, describe, expect, mock, test } from "bun:test";

import { makeAuthEvent } from "#test/helpers/auth-fakes";
import { mockSharedPrisma, sharedFake } from "#test/helpers/fake-prisma";
import { CONTENT_PAGE_SIZE_DEFAULT, PAGE_MAX } from "#shared/constants";

mockSharedPrisma();

let fake = false;
const real = await import("#server/utils/mini-fake-data");
mock.module("#server/utils/mini-fake-data", () => ({ ...real, isMiniFakeDataEnabled: () => fake }));

const discover = (await import("#server/api/mini/discover.get")).default;
const tags = (await import("#server/api/mini/tags.get")).default;
const like = (await import("#server/api/mini/likes/[cid].post")).default;

interface DiscoverQuery {
  where?: { type?: number; status?: number; OR?: Array<Record<string, { contains: string }>> };
  skip?: number;
  take?: number;
}

function event(query: string, peer = "127.0.0.1") {
  return makeAuthEvent({
    method: "GET",
    peer,
    url: "/api/mini/discover?" + query,
    headers: { host: "localhost" },
  }).event;
}

let queryArgs: DiscoverQuery | null = null;
let rows: Array<Record<string, unknown>> = [];

beforeEach(() => {
  fake = false;
  queryArgs = null;
  rows = Array.from({ length: CONTENT_PAGE_SIZE_DEFAULT + 1 }, (_, cid) => ({
    cid,
    title: "标题",
    content: "正文关键词",
    desc: "",
    create_time: new Date("2026-03-01T00:00:00Z"),
    contentrelations: [{ mid: 8 }],
  }));
  sharedFake.on("informations", "findUnique", async () => ({ value: "photo" }));
  sharedFake.on("metas", "findFirst", async () => ({ mid: 8 }));
  sharedFake.on("contents", "count", async () => 1);
  sharedFake.on("contents", "findMany", async (options: DiscoverQuery) => {
    queryArgs = options;
    return rows;
  });
});

describe("mini/discover.get", () => {
  test("正文搜索限定公开文章，分页且仅返回摘要", async () => {
    const result = await discover(event("q=" + encodeURIComponent("关键词") + "&page=2"));
    expect(queryArgs).toMatchObject({ skip: CONTENT_PAGE_SIZE_DEFAULT, where: { type: 0, status: 1 } });
    expect(result.data.more).toBe(true);
    expect(result.data.items).toHaveLength(CONTENT_PAGE_SIZE_DEFAULT);
    expect(result.data.items[0]).toMatchObject({ snippet: "正文关键词", photo: true });
    expect(result.data.items[0]).not.toHaveProperty("content");
  });

  test("搜索词里的 LIKE 通配符按字面匹配", async () => {
    await discover(event("q=" + encodeURIComponent("50%_\\x")));
    expect(queryArgs?.where?.OR?.[0]?.title?.contains).toBe("50\\%\\_\\\\x");
  });

  test("命中正文时截取关键词附近摘要并补省略号", async () => {
    rows = [
      {
        cid: 1,
        title: "标题",
        desc: "摘要内容不匹配",
        content: "a".repeat(40) + "关键词" + "b".repeat(200),
        create_time: new Date("2026-03-01T00:00:00Z"),
        contentrelations: [],
      },
    ];
    const result = await discover(event("q=" + encodeURIComponent("关键词")));
    const item = result.data.items[0]!;
    expect(item.snippet.startsWith("…")).toBe(true);
    expect(item.snippet).toContain("关键词");
    expect(item.photo).toBe(false);
    expect(result.data.more).toBe(false);
  });

  test("标签过滤不匹配同编号分类，空参数拒绝查询", async () => {
    await expect(discover(event("q="))).rejects.toMatchObject({ statusCode: 400 });
    await discover(event("tag=42"));
    expect(queryArgs).toMatchObject({ where: { contentrelations: { some: { mid: 42, metas: { type: "tag" } } } } });
  });

  test("非法分页/页码越界/超长搜索词/非法标签 → 400", async () => {
    await expect(discover(event("q=x&page=0"))).rejects.toMatchObject({ statusCode: 400 });
    await expect(discover(event("q=x&page=" + (PAGE_MAX + 1)))).rejects.toMatchObject({ statusCode: 400 });
    await expect(discover(event("q=" + "a".repeat(81)))).rejects.toMatchObject({ statusCode: 400 });
    await expect(discover(event("tag=abc"))).rejects.toMatchObject({ statusCode: 400 });
    await expect(discover(event("tag=0"))).rejects.toMatchObject({ statusCode: 400 });
    expect(queryArgs).toBeNull();
  });

  test("随机文章只取一篇且不缓存", async () => {
    const { event: ev, headers } = makeAuthEvent({
      method: "GET",
      peer: "127.0.0.1",
      url: "/api/mini/discover?random=1",
      headers: { host: "localhost" },
    });
    const result = await discover(ev);
    expect(queryArgs).toMatchObject({ skip: 0, take: 1 });
    expect(result.data.items).toHaveLength(1);
    expect(headers["cache-control"]).toBe("no-store");
  });

  test("审核模式只提供占位文章并禁止点赞", async () => {
    fake = true;
    expect((await discover(event("random=1"))).data.items[0]?.id).toBe(real.MINI_FAKE_CONTENT_ID);
    expect((await discover(event("tag=42"))).data.items).toEqual([]);
    expect(() => like(event(""))).toThrow("文章不存在");
    expect(queryArgs).toBeNull();
  });
});

describe("mini/tags.get", () => {
  test("只统计已发布文章数并过滤空标签、按数量倒序", async () => {
    let metaArgs: unknown = null;
    sharedFake.on("metas", "findMany", async (options: unknown) => {
      metaArgs = options;
      return [
        { mid: 1, name: "B", _count: { contentrelations: 2 } },
        { mid: 2, name: "A", _count: { contentrelations: 5 } },
        { mid: 3, name: "Z", _count: { contentrelations: 0 } },
      ];
    });
    const result = await tags(event(""));
    expect(metaArgs).toMatchObject({
      where: { type: "tag" },
      select: { _count: { select: { contentrelations: { where: { content: { type: 0, status: 1 } } } } } },
    });
    expect(result.data).toEqual([
      { mid: 2, name: "A", count: 5 },
      { mid: 1, name: "B", count: 2 },
    ]);
  });

  test("审核模式隐藏标签", async () => {
    fake = true;
    let called = false;
    sharedFake.on("metas", "findMany", async () => {
      called = true;
      return [];
    });
    expect((await tags(event(""))).data).toEqual([]);
    expect(called).toBe(false);
  });
});
