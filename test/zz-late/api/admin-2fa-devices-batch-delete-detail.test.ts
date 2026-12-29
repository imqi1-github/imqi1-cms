/**
 * server/api/admin/2fa/devices/batch-delete.post.ts 集成测:
 *  - 未登录 → 401
 *  - CSRF 走 body(csrfToken),缺失/不匹配 → 403
 *  - ids 缺省/非数组/空数组/全非法 → 400
 *  - 混合非法值 → 只删去重后的正整数(where.id.in),返回 count
 *  - revokeTrustedDevices 返 0(不存在/不属于当前用户)→ 404
 *  - 未知异常 → 500
 */
import { beforeEach, describe, expect, test } from "bun:test";

import { CSRF_TOKEN, callAdmin, loginSessionCookie } from "#test/helpers/admin";
import { sharedFake } from "#test/helpers/fake-prisma";

const batchDeleteHandler = (await import("#server/api/admin/2fa/devices/batch-delete.post")).default;

const URL = "/api/admin/2fa/devices/batch-delete";
const seenWheres: Array<{ id: { in: number[] }; userId: number }> = [];
let deleteCount = 1;

beforeEach(() => {
  seenWheres.length = 0;
  deleteCount = 1;
  sharedFake.on("trusted_devices", "deleteMany", async ({ where }: { where: { id: { in: number[] }; userId: number } }) => {
    seenWheres.push(where);
    return { count: deleteCount };
  });
});

async function withCsrfCookie(): Promise<string> {
  const session = await loginSessionCookie();
  return `${session}; csrf_token=${CSRF_TOKEN}`;
}

describe("admin/2fa/devices/batch-delete(批量撤回信任设备)", () => {
  test("未登录 → 401", async () => {
    await expect(
      callAdmin(batchDeleteHandler, {
        method: "POST",
        url: URL,
        cookie: `csrf_token=${CSRF_TOKEN}`,
        body: { ids: [1], csrfToken: CSRF_TOKEN },
      }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  test("CSRF 缺失 → 403", async () => {
    const cookie = await withCsrfCookie();
    await expect(
      callAdmin(batchDeleteHandler, {
        method: "POST",
        url: URL,
        cookie,
        body: { ids: [1] },
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(seenWheres).toHaveLength(0);
  });

  test("CSRF 不匹配 → 403", async () => {
    const cookie = await withCsrfCookie();
    await expect(
      callAdmin(batchDeleteHandler, {
        method: "POST",
        url: URL,
        cookie,
        body: { ids: [1], csrfToken: "wrong-token-xxxxxxxxxxxxxxxxxx" },
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(seenWheres).toHaveLength(0);
  });

  test("ids 缺省 → 400", async () => {
    const cookie = await withCsrfCookie();
    await expect(
      callAdmin(batchDeleteHandler, {
        method: "POST",
        url: URL,
        cookie,
        body: { csrfToken: CSRF_TOKEN },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test("ids 非数组 → 400", async () => {
    const cookie = await withCsrfCookie();
    await expect(
      callAdmin(batchDeleteHandler, {
        method: "POST",
        url: URL,
        cookie,
        body: { ids: "1", csrfToken: CSRF_TOKEN },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test("ids 空数组 → 400", async () => {
    const cookie = await withCsrfCookie();
    await expect(
      callAdmin(batchDeleteHandler, {
        method: "POST",
        url: URL,
        cookie,
        body: { ids: [], csrfToken: CSRF_TOKEN },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test("ids 全非法 → 400", async () => {
    const cookie = await withCsrfCookie();
    await expect(
      callAdmin(batchDeleteHandler, {
        method: "POST",
        url: URL,
        cookie,
        body: { ids: [0, -1, 1.5, "2", null, true], csrfToken: CSRF_TOKEN },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(seenWheres).toHaveLength(0);
  });

  test("混合非法值 → 只删去重后的正整数", async () => {
    deleteCount = 2;
    const cookie = await withCsrfCookie();
    const r = await callAdmin(batchDeleteHandler, {
      method: "POST",
      url: URL,
      cookie,
      body: { ids: [1, 2, 1, 0, -3, 1.5, "4", null, true], csrfToken: CSRF_TOKEN },
    });
    expect(r).toEqual({ success: true, count: 2 });
    expect(seenWheres).toEqual([{ id: { in: [1, 2] }, userId: 1 }]);
  });

  test("revoke 返 0(不存在/非本人)→ 404", async () => {
    deleteCount = 0;
    const cookie = await withCsrfCookie();
    await expect(
      callAdmin(batchDeleteHandler, {
        method: "POST",
        url: URL,
        cookie,
        body: { ids: [999], csrfToken: CSRF_TOKEN },
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  test("未知异常 → 500", async () => {
    sharedFake.on("trusted_devices", "deleteMany", async () => {
      throw new Error("db boom");
    });
    const cookie = await withCsrfCookie();
    await expect(
      callAdmin(batchDeleteHandler, {
        method: "POST",
        url: URL,
        cookie,
        body: { ids: [1], csrfToken: CSRF_TOKEN },
      }),
    ).rejects.toMatchObject({ statusCode: 500 });
  });
});
