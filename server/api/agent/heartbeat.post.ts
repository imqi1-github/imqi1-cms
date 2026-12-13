import { setHeader } from "h3";

import { defineTypedApiHandler } from "#server/types/typedApi";
import { requireOwnerAgent } from "#server/utils/owner-auth";
import { toPublicOwnerStatus, updateOwnerStatus } from "#server/utils/owner-status";
import { publishOwnerStatus } from "#server/utils/realtime";
import { OwnerHeartbeatSchema } from "#server/utils/schemas";

export default defineTypedApiHandler(
  { body: OwnerHeartbeatSchema, description: "桌面助手心跳" },
  async (event, { body }) => {
    setHeader(event, "Cache-Control", "private, no-store, max-age=0");

    requireOwnerAgent(event);
    const row = await updateOwnerStatus({
      state: body.state,
      activity: body.activity,
      activitySource: body.activitySource,
    });
    publishOwnerStatus();

    return {
      success: true,
      data: {
        status: toPublicOwnerStatus(row),
      },
    };
  },
);
