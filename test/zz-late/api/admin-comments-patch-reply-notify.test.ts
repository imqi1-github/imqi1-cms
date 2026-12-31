import { beforeEach, describe, expect, mock, test } from "bun:test";

import { CSRF_TOKEN, callAdmin, loginSessionCookie } from "#test/helpers/admin";
import { mockSharedPrisma, sharedFake } from "#test/helpers/fake-prisma";

mockSharedPrisma();

// ===== 邮件通知:只记录调用 =====
const replyCalls: unknown[][] = [];
mock.module("#server/utils/mail", () => ({
  notifyCommentReply: (...a: unknown[]) => {
    replyCalls.push(a);
  },
}));

const handler = (await import("#server/api/admin/comments/[id].patch")).default;

// 通知是 fire-and-forget，等一轮宏任务让 mock 的异步链跑完
const flushNotify = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
  replyCalls.length = 0;
  sharedFake.on("comments", "findUnique", async () => ({ coid: 1, cid: 10, status: 0 }));
  sharedFake.on("comments", "findFirst", async () => ({ name: "父君", mail: "p@x.com", content: "父评论" }));
  sharedFake.on("comments", "update", async ({ data }: { data: { status?: number } }) => ({
    coid: 1,
    cid: 10,
    status: data.status ?? 0,
    name: "子君",
    link: null,
    content: "回复内容",
    create_time: new Date(),
    parent_id: 2,
    content_ref: null,
  }));
  sharedFake.on("contents", "update", async () => ({}));
});

describe("admin/comments/[id].patch:回复审核通过补发通知", () => {
  test("0→1 且是回复 → 补发被回复者通知,带回复原文", async () => {
    const cookie = await loginSessionCookie();
    const r = (await callAdmin(handler, {
      method: "PATCH",
      cookie: cookie + "; csrf_token=" + CSRF_TOKEN,
      params: { id: "1" },
      body: { csrfToken: CSRF_TOKEN, status: 1 },
    })) as { success: boolean };
    expect(r.success).toBe(true);
    await flushNotify();
    expect(replyCalls).toHaveLength(1);
    expect(replyCalls[0]).toEqual([10, "父君", "p@x.com", "父评论", "子君", "回复内容", 1]);
  });

  test("状态未变成已发布(仅编辑内容 / 1→0) → 不发通知", async () => {
    const cookie = await loginSessionCookie();
    await callAdmin(handler, {
      method: "PATCH",
      cookie: cookie + "; csrf_token=" + CSRF_TOKEN,
      params: { id: "1" },
      body: { csrfToken: CSRF_TOKEN, content: "改内容" },
    });
    await flushNotify();
    expect(replyCalls).toHaveLength(0);

    sharedFake.on("comments", "findUnique", async () => ({ coid: 1, cid: 10, status: 1 }));
    await callAdmin(handler, {
      method: "PATCH",
      cookie: cookie + "; csrf_token=" + CSRF_TOKEN,
      params: { id: "1" },
      body: { csrfToken: CSRF_TOKEN, status: 0 },
    });
    await flushNotify();
    expect(replyCalls).toHaveLength(0);
  });

  test("父评论无邮箱 → 不发", async () => {
    sharedFake.on("comments", "findFirst", async () => ({ name: "父君", mail: null, content: "父评论" }));
    const cookie = await loginSessionCookie();
    await callAdmin(handler, {
      method: "PATCH",
      cookie: cookie + "; csrf_token=" + CSRF_TOKEN,
      params: { id: "1" },
      body: { csrfToken: CSRF_TOKEN, status: 1 },
    });
    await flushNotify();
    expect(replyCalls).toHaveLength(0);
  });
});
