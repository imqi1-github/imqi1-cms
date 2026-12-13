import { beforeEach, describe, expect, mock, test } from "bun:test";

const CITY_BY_IP: Record<string, { city: string; province: string; isDomestic: boolean; country: string }> = {
  "1.1.1.1": { city: "成都", province: "四川", isDomestic: true, country: "中国" },
  "2.2.2.2": { city: "北京", province: "北京", isDomestic: true, country: "中国" },
  "3.3.3.3": { city: "成都", province: "四川", isDomestic: true, country: "中国" },
};
const EMPTY_CITY = { city: "", province: "", isDomestic: false, country: "" };

// 城市解析依赖 qqwry 数据文件，这里替换为按 IP 固定返回，聚合逻辑才可断言
mock.module("#server/utils/ip-location", () => ({
  resolveCity: async (ip: string) => {
    const hit = CITY_BY_IP[ip];
    return hit ? { ...hit } : { ...EMPTY_CITY, city: null, province: null };
  },
}));

const {
  buildVisitors,
  registerPeer,
  resetRealtimeStateForTests,
  sendSnapshot,
  unregisterPeer,
} = await import("#server/utils/realtime");

function fakePeer(id: string) {
  return {
    id,
    sent: [] as string[],
    send(data: string) {
      this.sent.push(data);
    },
    close() {},
  };
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
  resetRealtimeStateForTests();
});

describe("访客在线人数聚合", () => {
  test("同一访客多开标签只算一个人", async () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    registerPeer(fakePeer("p2"), "visitor-a", "2.2.2.2");
    await flush();

    const visitors = buildVisitors();
    expect(visitors.total).toBe(1);
    expect(visitors.cities).toEqual([{ name: "成都", count: 1 }]);
  });

  test("不同访客按城市累加，仅保留前 3", async () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    registerPeer(fakePeer("p2"), "visitor-b", "2.2.2.2");
    registerPeer(fakePeer("p3"), "visitor-c", "3.3.3.3");
    await flush();

    const visitors = buildVisitors();
    expect(visitors.total).toBe(3);
    expect(visitors.cities[0]).toEqual({ name: "成都", count: 2 });
    expect(visitors.cities[1]).toEqual({ name: "北京", count: 1 });
  });

  test("最后一个标签关闭后城市计数归零并被移除", async () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    registerPeer(fakePeer("p2"), "visitor-a", "1.1.1.1");
    await flush();
    expect(buildVisitors().cities).toEqual([{ name: "成都", count: 1 }]);

    unregisterPeer("p1");
    expect(buildVisitors().total).toBe(1);
    expect(buildVisitors().cities).toEqual([{ name: "成都", count: 1 }]);

    unregisterPeer("p2");
    expect(buildVisitors()).toEqual({ total: 0, cities: [] });
  });

  test("未注册的 peer 重复注销不报错", () => {
    expect(() => unregisterPeer("missing")).not.toThrow();
  });

  test("同 IP 每分钟建连超过上限时拒绝", () => {
    const ip = "9.9.9.9";
    for (let i = 0; i < 60; i++) {
      expect(registerPeer(fakePeer(`p${i}`), `visitor-${i}`, ip)).toBe(true);
    }
    expect(registerPeer(fakePeer("p60"), "visitor-60", ip)).toBe(false);
  });

  test("首帧快照带当前访客聚合", async () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    await flush();

    const peer = fakePeer("p2");
    await sendSnapshot(peer);
    const snapshot = JSON.parse(peer.sent[0] ?? "{}");
    expect(snapshot.type).toBe("snapshot");
    expect(snapshot.visitors.total).toBe(1);
    expect(snapshot.visitors.cities[0]).toEqual({ name: "成都", count: 1 });
  });
});
