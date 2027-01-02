import "#test/helpers/nitro-globals";

import { beforeEach, describe, expect, mock, test } from "bun:test";

import { makeAuthEvent } from "#test/helpers/auth-fakes";
import { mockSharedPrisma, sharedFake } from "#test/helpers/fake-prisma";

mockSharedPrisma();
// 点赞写库后的缓存失效是 best-effort，单测统一短路
mock.module("#server/utils/content-cache", () => ({ invalidateContentCaches: async () => ({}) }));

let fake = false;
const realMiniFake = await import("#server/utils/mini-fake-data");
mock.module("#server/utils/mini-fake-data", () => ({ ...realMiniFake, isMiniFakeDataEnabled: () => fake }));

const getHandler = (await import("#server/api/mini/likes/[cid].get")).default;
const postHandler = (await import("#server/api/mini/likes/[cid].post")).default;

function req(method: "GET" | "POST", cid: string, peer = "10.9.21.1") {
  return makeAuthEvent({
    method,
    peer,
    params: { cid },
    url: `/api/mini/likes/${cid}`,
    headers: { host: "imqi1.com", "user-agent": "wx-mini" },
    body: method === "POST" ? {} : undefined,
  });
}

let contentExists = true;
let count = 3;
let likedRow: { id: number } | null = null;
let createdCount = 0;
let contentQueries = 0;

beforeEach(() => {
  fake = false;
  contentExists = true;
  count = 3;
  likedRow = null;
  createdCount = 0;
  contentQueries = 0;
  sharedFake.on("contents", "findFirst", async () => {
    contentQueries++;
    return contentExists ? { cid: 10 } : null;
  });
  sharedFake.on("likes", "aggregate", async () => ({ _count: { _all: count } }));
  sharedFake.on("likes", "findFirst", async () => likedRow);
  sharedFake.on("likes", "create", async () => {
    createdCount++;
    return {};
  });
});

describe("mini/likes/[cid]", () => {
  test("GET 返回点赞数与是否已赞，且禁止缓存", async () => {
    const { event, headers } = req("GET", "10");
    const result = await getHandler(event);
    expect(result).toEqual({ success: true, data: { cid: 10, count: 3, liked: false } });
    expect(headers["cache-control"]).toBe("private, no-store");

    likedRow = { id: 1 };
    expect((await getHandler(req("GET", "10").event)).data).toMatchObject({ liked: true });
  });

  test("POST 点赞创建成功返回最新计数，且禁止缓存", async () => {
    count = 4;
    const { event, headers } = req("POST", "10", "10.9.21.2");
    const result = await postHandler(event);
    expect(result).toEqual({ success: true, data: { cid: 10, count: 4, liked: true, created: true } });
    expect(createdCount).toBe(1);
    expect(headers["cache-control"]).toBe("private, no-store");
  });

  test("cid 非法 → 400；文章不存在 → 404", async () => {
    await expect(async () => getHandler(req("GET", "abc").event)).rejects.toMatchObject({ statusCode: 400 });
    await expect(async () => postHandler(req("POST", "abc").event)).rejects.toMatchObject({ statusCode: 400 });
    contentExists = false;
    await expect(async () => getHandler(req("GET", "99").event)).rejects.toMatchObject({ statusCode: 404 });
    await expect(async () => postHandler(req("POST", "99").event)).rejects.toMatchObject({ statusCode: 404 });
  });

  test("审核模式直接 404 且不查库", async () => {
    fake = true;
    await expect(async () => getHandler(req("GET", "10").event)).rejects.toMatchObject({ statusCode: 404 });
    await expect(async () => postHandler(req("POST", "10").event)).rejects.toMatchObject({ statusCode: 404 });
    expect(contentQueries).toBe(0);
    expect(createdCount).toBe(0);
  });
});
