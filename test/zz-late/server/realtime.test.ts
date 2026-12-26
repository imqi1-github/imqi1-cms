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
  buildVisitorDetails,
  pruneDisconnectedVisitors,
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
    // 归属地跟随最新一次连接的 IP（与后台显示的 IP 保持一致）
    expect(visitors.cities).toEqual([{ name: "北京", count: 1 }]);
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

describe("后台在线访客明细", () => {
  test("带真实 IP、连接数与在线时间", () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    registerPeer(fakePeer("p2"), "visitor-a", "1.1.1.1");
    registerPeer(fakePeer("p3"), "visitor-b", "2.2.2.2");

    const details = buildVisitorDetails();
    expect(details).toHaveLength(2);

    const a = details.find(d => d.visitorId === "visitor-a")!;
    expect(a.ip).toBe("1.1.1.1");
    expect(a.connections).toBe(2);
    expect(a.firstSeen).toBeGreaterThan(0);
    expect(a.lastSeen).toBeGreaterThanOrEqual(a.firstSeen);

    const b = details.find(d => d.visitorId === "visitor-b")!;
    expect(b.ip).toBe("2.2.2.2");
    expect(b.connections).toBe(1);
  });

  test("同浏览器换网络后 IP 取最新连接", () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    registerPeer(fakePeer("p2"), "visitor-a", "9.9.9.9");

    expect(buildVisitorDetails()[0]!.ip).toBe("9.9.9.9");
  });

  test("最后一个连接断开后明细移除该访客", () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    expect(buildVisitorDetails()).toHaveLength(1);

    unregisterPeer("p1");
    expect(buildVisitorDetails()).toEqual([]);
  });

  test("公开聚合不含 IP（明细只走后台接口）", () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    expect(JSON.stringify(buildVisitors())).not.toContain("1.1.1.1");
  });
});

describe("断线宽限与在线时长", () => {
  test("短暂断线后重连沿用原 firstSeen（在线时长不归零）", () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    const firstSeen = buildVisitorDetails()[0]!.firstSeen;

    unregisterPeer("p1");
    registerPeer(fakePeer("p2"), "visitor-a", "1.1.1.1");

    expect(buildVisitorDetails()[0]!.firstSeen).toBe(firstSeen);
  });

  test("断线中的访客不计入公开在线数", () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    expect(buildVisitors().total).toBe(1);

    unregisterPeer("p1");
    expect(buildVisitors().total).toBe(0);
    expect(buildVisitors().cities).toEqual([]);
  });

  test("断线中的访客不出现在后台明细里", () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    unregisterPeer("p1");
    expect(buildVisitorDetails()).toEqual([]);
  });

  test("超出宽限期的访客被清理，重连后重新计时", () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    unregisterPeer("p1");

    // 宽限期 10 分钟，超过后记录被清掉
    pruneDisconnectedVisitors(Date.now() + 11 * 60_000);

    registerPeer(fakePeer("p2"), "visitor-a", "1.1.1.1");
    const details = buildVisitorDetails();
    expect(details).toHaveLength(1);
    expect(details[0]!.firstSeen).toBeGreaterThan(Date.now() - 5000);
  });

  test("重连换了出口 IP 时城市重新解析", async () => {
    registerPeer(fakePeer("p1"), "visitor-a", "1.1.1.1");
    await flush();
    expect(buildVisitorDetails()[0]!.city).toBe("成都");

    registerPeer(fakePeer("p2"), "visitor-a", "2.2.2.2");
    await flush();
    expect(buildVisitorDetails()[0]!.ip).toBe("2.2.2.2");
    expect(buildVisitorDetails()[0]!.city).toBe("北京");
  });
});
