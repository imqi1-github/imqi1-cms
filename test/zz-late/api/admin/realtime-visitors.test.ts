import "#test/helpers/nitro-globals";

import { beforeEach, describe, expect, test } from "bun:test";

import { callAdmin, loginSessionCookie } from "#test/helpers/admin";

const handler = (await import("#server/api/admin/realtime-visitors.get")).default;
const { registerPeer, resetRealtimeStateForTests } = await import("#server/utils/realtime");

function fakePeer(id: string) {
  return {
    id,
    send() {},
    close() {},
  };
}

beforeEach(() => {
  resetRealtimeStateForTests();
});

describe("后台在线访客明细接口", () => {
  test("未登录 401", async () => {
    await expect(callAdmin(handler, { method: "GET" })).rejects.toThrow();
  });

  test("登录后返回在线访客的 IP 与连接数", async () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.2.3.4");
    registerPeer(fakePeer("p2"), "visitor-a", "1.2.3.4");
    registerPeer(fakePeer("p3"), "visitor-b", "5.6.7.8");

    const cookie = await loginSessionCookie();
    const res = (await callAdmin(handler, { method: "GET", cookie })) as {
      visitors: Array<{ visitorId: string; ip: string; connections: number }>;
    };

    expect(res.visitors).toHaveLength(2);
    const a = res.visitors.find(v => v.visitorId === "visitor-a")!;
    expect(a.ip).toBe("1.2.3.4");
    expect(a.connections).toBe(2);
    expect(res.visitors.find(v => v.visitorId === "visitor-b")!.ip).toBe("5.6.7.8");
  });

  test("无访客在线时返回空数组", async () => {
    const cookie = await loginSessionCookie();
    const res = (await callAdmin(handler, { method: "GET", cookie })) as { visitors: unknown[] };
    expect(res.visitors).toEqual([]);
  });
});
