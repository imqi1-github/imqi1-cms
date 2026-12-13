/**
 * 后台点赞计数的草稿口径（回归 bug：草稿文章点赞数恒 0）：
 *  - 后台列表曾复用公开接口 /api/likes/counts，而公开接口过滤 status=1 ⇒ 撤回为草稿后历史点赞被滤掉
 *  - /api/admin/likes/[cid] 曾按 status=1 查文章 ⇒ 打开草稿的点赞明细直接 404
 * 本测锁死：后台接口不过滤文章状态。
 */
import { beforeEach, describe, expect, test } from "bun:test";

import { callAdmin, loginSessionCookie } from "#test/helpers/admin";
import { sharedFake } from "#test/helpers/fake-prisma";

const countsHandler = (await import("#server/api/admin/likes/counts.get")).default as unknown as (
  e: never
) => Promise<{ success: boolean; data: Record<string, number> }>;
const detailHandler = (await import("#server/api/admin/likes/[cid].get")).default as unknown as (
  e: never
) => Promise<{
  success: boolean;
  data: { article: { cid: number; title: string }; items: unknown[]; pagination: { total: number } };
}>;

describe("admin/likes 计数（草稿不归零）", () => {
  beforeEach(() => {
    // 草稿文章（status=0）
    sharedFake.on("contents", "findUnique", async () => ({ cid: 7, title: "草稿文章" }));
    sharedFake.on("likes", "groupBy", async () => [{ cid: 7, _count: { _all: 3 } }]);
    sharedFake.on("likes", "findMany", async () => [
      { id: 11, fingerprint: "f".repeat(32), ip: "1.2.3.4", user_agent: "ua", create_time: new Date() },
    ]);
    sharedFake.on("likes", "count", async () => 1);
  });

  test("未登录 → 401", async () => {
    await expect(callAdmin(countsHandler, { method: "GET" })).rejects.toMatchObject({ statusCode: 401 });
  });

  test("不传 cids 时不带 content/status 过滤", async () => {
    let capturedArgs: { where?: unknown } | undefined;
    sharedFake.on("likes", "groupBy", async (args: typeof capturedArgs) => {
      capturedArgs = args;
      return [{ cid: 7, _count: { _all: 3 } }];
    });

    const cookie = await loginSessionCookie();
    const r = (await callAdmin(countsHandler, { method: "GET", cookie })) as Awaited<ReturnType<typeof countsHandler>>;

    expect(capturedArgs?.where).toBeUndefined();
    expect(r.data).toEqual({ "7": 3 });
  });

  test("传 cids 时只按 cid IN 过滤，缺失 cid 补 0", async () => {
    let capturedArgs: { where?: unknown } | undefined;
    sharedFake.on("likes", "groupBy", async (args: typeof capturedArgs) => {
      capturedArgs = args;
      return [{ cid: 7, _count: { _all: 3 } }];
    });

    const cookie = await loginSessionCookie();
    const r = (await callAdmin(countsHandler, {
      method: "GET",
      cookie,
      url: "/api/admin/likes/counts?cids=7,8,8,abc",
    })) as Awaited<ReturnType<typeof countsHandler>>;

    expect(capturedArgs?.where).toEqual({ cid: { in: [7, 8] } });
    expect(r.data).toEqual({ "7": 3, "8": 0 });
  });

  test("点赞明细：草稿文章可查（不再 404）", async () => {
    const cookie = await loginSessionCookie();
    const r = (await callAdmin(detailHandler, {
      method: "GET",
      cookie,
      params: { cid: "7" },
    })) as Awaited<ReturnType<typeof detailHandler>>;

    expect(r.success).toBe(true);
    expect(r.data.article.cid).toBe(7);
    expect(r.data.pagination.total).toBe(1);
  });
});
