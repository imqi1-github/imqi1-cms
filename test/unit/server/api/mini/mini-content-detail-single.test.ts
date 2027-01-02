import "#test/helpers/nitro-globals";

import { beforeEach, describe, expect, mock, test } from "bun:test";

import { makeAuthEvent } from "#test/helpers/auth-fakes";
import { mockSharedPrisma, sharedFake } from "#test/helpers/fake-prisma";
import { siteConfig } from "~~/site.config";

mockSharedPrisma();

let fakeDataEnabled = false;
const realMiniFake = await import("#server/utils/mini-fake-data");
mock.module("#server/utils/mini-fake-data", () => ({
  ...realMiniFake,
  isMiniFakeDataEnabled: () => fakeDataEnabled,
}));

let content: Record<string, unknown> | null = null;
sharedFake.on("contents", "findFirst", async () => content);

let relatedRows: Array<Record<string, unknown>> = [];
sharedFake.on("contents", "findMany", async () => relatedRows);

const handler = (await import("#server/api/mini/content/[id].get")).default;

function ev(peer: string, id: string) {
  return makeAuthEvent({
    method: "GET",
    peer,
    params: { id },
    url: `/api/mini/content/${id}`,
    headers: { host: "imqi1.com" },
  }).event;
}

beforeEach(() => {
  fakeDataEnabled = false;
  content = {
    cid: 10,
    slug: "hello-world",
    title: "文章标题",
    desc: "简介",
    show_toc: true,
    content: "# Markdown 原文",
    covers: JSON.stringify([{ url: "/imgs/a.webp", title: "封面一" }, { url: "/imgs/b.webp" }]),
    create_time: new Date("2026-03-01T00:00:00Z"),
    contentrelations: [
      { mid: 5, metas: { mid: 5, name: "笔记", slug: "note", type: "category" } },
      { mid: 6, metas: { mid: 6, name: "Nuxt", slug: "nuxt", type: "tag" } },
      { mid: 7, metas: null },
    ],
    travels: [{ travel: { id: 3, name: "杭州" } }],
  };
  relatedRows = [
    {
      cid: 11,
      title: "相关一",
      covers: JSON.stringify([{ url: "/imgs/r.webp" }]),
      create_time: new Date("2026-02-01T00:00:00Z"),
      contentrelations: [{ mid: 6, metas: { mid: 6, type: "tag" } }],
    },
    {
      cid: 12,
      title: "不相关",
      covers: "[]",
      create_time: new Date("2026-02-02T00:00:00Z"),
      contentrelations: [{ mid: 8, metas: { mid: 8, type: "tag" } }],
    },
  ];
});

describe("mini/content/[id].get", () => {
  test("cid 非法 → 400;文章不存在 → 404", async () => {
    await expect(handler(ev("10.9.11.1", "abc"))).rejects.toMatchObject({ statusCode: 400 });
    content = null;
    await expect(handler(ev("10.9.11.2", "999"))).rejects.toMatchObject({ statusCode: 404 });
  });

  test("返回 Markdown 原文、绝对封面、分类列表", async () => {
    const r = (await handler(ev("10.9.11.3", "10"))) as unknown as {
      success: boolean;
      data: {
        id: number;
        url: string;
        content: string;
        cover: string;
        covers: Array<{ url: string; title: string }>;
        categories: Array<{ mid: number; slug: string }>;
        showToc: boolean;
        likesEnabled: boolean;
      };
    };
    expect(r.success).toBe(true);
    expect(r.data.id).toBe(10);
    expect(r.data.url).toBe(`${siteConfig.site.url}/content/note/hello-world`);
    expect(r.data.showToc).toBe(true);
    expect(r.data.likesEnabled).toBe(true);
    // 返回原文而非渲染 HTML,交给端上解析
    expect(r.data.content).toBe("# Markdown 原文");
    expect(r.data.covers).toHaveLength(2);
    expect(String(r.data.covers[0]!.url)).toContain("/imgs/a.webp");
    expect(r.data.covers[0]!.title).toBe("封面一");
    expect(r.data.cover).toBe(r.data.covers[0]!.url);
    // 分类:null 元数据被过滤
    expect(r.data.categories.map(c => c.mid)).toEqual([5]);
  });

  test("返回标签、关联地点与按共享标签过滤的相关文章", async () => {
    const r = (await handler(ev("10.9.11.6", "10"))) as unknown as {
      data: {
        tags: Array<{ mid: number; name: string; slug: string }>;
        travels: Array<{ id: number; name: string }>;
        related: Array<{ id: number; title: string; cover: string; photo: boolean }>;
      };
    };
    expect(r.data.tags).toEqual([{ mid: 6, name: "Nuxt", slug: "nuxt" }]);
    expect(r.data.travels).toEqual([{ id: 3, name: "杭州" }]);
    expect(r.data.related.map(item => item.id)).toEqual([11]);
    expect(String(r.data.related[0]!.cover)).toContain("/imgs/r.webp");
    expect(r.data.related[0]!.photo).toBe(false);
  });

  test("审核模式:只认占位文章 id,其余 404", async () => {
    fakeDataEnabled = true;
    const ok = (await handler(ev("10.9.11.4", "1"))) as unknown as { data: { id: number } };
    expect(ok.data.id).toBe(1);
    await expect(handler(ev("10.9.11.5", "10"))).rejects.toMatchObject({ statusCode: 404 });
  });
});
