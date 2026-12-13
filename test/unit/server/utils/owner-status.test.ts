import { describe, expect, test } from "bun:test";

import { OWNER_ONLINE_TTL_MS } from "#shared/constants";
import { toPublicOwnerStatus, type OwnerStatusRow } from "#server/utils/owner-status";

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
