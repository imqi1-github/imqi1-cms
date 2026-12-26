import { describe, expect, test } from "bun:test";

import { OWNER_ONLINE_TTL_MS } from "#shared/constants";
import { getPublicOwnerStatus, toPublicOwnerStatus, updateOwnerStatus, type OwnerStatusRow } from "#server/utils/owner-status";

const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);

function row(overrides: Partial<OwnerStatusRow> = {}): OwnerStatusRow {
  return {
    state: "online",
    activity: "Coding",
    activitySource: "auto",
    lastSeen: new Date(NOW - 5_000),
    updatedAt: new Date(NOW - 5_000),
    ...overrides,
  };
}

describe("toPublicOwnerStatus", () => {
  test("心跳新鲜 → 在线并下发活动", () => {
    const status = toPublicOwnerStatus(row(), NOW);
    expect(status.online).toBe(true);
    expect(status.state).toBe("online");
    expect(status.activity).toBe("Coding");
    expect(status.lastSeenAt).toBe(new Date(NOW - 5_000).toISOString());
  });

  test("超过在线 TTL → 离线且清空活动", () => {
    const status = toPublicOwnerStatus(row({ lastSeen: new Date(NOW - OWNER_ONLINE_TTL_MS - 1) }), NOW);
    expect(status.online).toBe(false);
    expect(status.state).toBe("offline");
    expect(status.activity).toBe("");
  });

  test("隐身即使心跳新鲜也不在线", () => {
    const status = toPublicOwnerStatus(row({ state: "invisible" }), NOW);
    expect(status.online).toBe(false);
    expect(status.state).toBe("offline");
  });

  test("状态为 offline 时心跳新鲜也不在线", () => {
    const status = toPublicOwnerStatus(row({ state: "offline" }), NOW);
    expect(status.online).toBe(false);
  });

  test("忙碌/离开仍算在线，空活动有兜底文案", () => {
    expect(toPublicOwnerStatus(row({ state: "busy", activity: "" }), NOW).activity).toBe("Busy");
    expect(toPublicOwnerStatus(row({ state: "away", activity: "" }), NOW).activity).toBe("Away");
    expect(toPublicOwnerStatus(row({ state: "busy" }), NOW).online).toBe(true);
  });

  test("在线但活动为空 → 活动保持空串（前端自行兜底）", () => {
    expect(toPublicOwnerStatus(row({ activity: "" }), NOW).activity).toBe("");
  });

  test("从未心跳（epoch）→ lastSeenAt/updatedAt 为 null", () => {
    const status = toPublicOwnerStatus(
      row({ lastSeen: new Date(0), updatedAt: new Date(0), state: "offline" }),
      NOW,
    );
    expect(status.lastSeenAt).toBeNull();
    expect(status.updatedAt).toBeNull();
    expect(status.online).toBe(false);
  });
});

describe("updateOwnerStatus session 独占", () => {
  test("claim 接管后仅当前 session 可写，其他 session 被拒且不改状态", async () => {
    const claimed = await updateOwnerStatus(
      { state: "online", activity: "Coding", activitySource: "auto" },
      { sessionId: "session-a", deviceName: "DESKTOP-A", claim: true },
    );
    expect(claimed.accepted).toBe(true);

    const rejected = await updateOwnerStatus(
      { state: "busy", activity: "Gaming", activitySource: "auto" },
      { sessionId: "session-b", deviceName: "LAPTOP-B" },
    );
    expect(rejected).toEqual({ accepted: false, ownerDeviceName: "DESKTOP-A" });
    const status = await getPublicOwnerStatus();
    expect(status.activity).toBe("Coding");

    const again = await updateOwnerStatus(
      { state: "busy", activity: "Writing", activitySource: "auto" },
      { sessionId: "session-a", deviceName: "DESKTOP-A" },
    );
    expect(again.accepted).toBe(true);
    expect((await getPublicOwnerStatus()).activity).toBe("Writing");
  });

  test("claim 无条件换主，旧 session 随后被拒", async () => {
    await updateOwnerStatus({ state: "online", activity: "Coding" }, { sessionId: "s1", claim: true });
    const taken = await updateOwnerStatus(
      { state: "online", activity: "Gaming" },
      { sessionId: "s2", deviceName: "LAPTOP", claim: true },
    );
    expect(taken.accepted).toBe(true);
    expect((await getPublicOwnerStatus()).activity).toBe("Gaming");

    const old = await updateOwnerStatus({ state: "busy", activity: "Old" }, { sessionId: "s1" });
    expect(old).toEqual({ accepted: false, ownerDeviceName: "LAPTOP" });
    expect((await getPublicOwnerStatus()).activity).toBe("Gaming");
  });

  test("旧版客户端缺省 session 无法抢占当前 session", async () => {
    const result = await updateOwnerStatus({ state: "online", activity: "Fresh" }, { sessionId: "fresh", claim: true });
    expect(result.accepted).toBe(true);
    const legacy = await updateOwnerStatus({ state: "busy", activity: "Legacy" });
    expect(legacy.accepted).toBe(false);
    expect((await getPublicOwnerStatus()).activity).toBe("Fresh");
  });
});
