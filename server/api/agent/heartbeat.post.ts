import { createError, setHeader } from "h3";

import { defineTypedApiHandler } from "#server/types/typedApi";
import { requireOwnerAgent } from "#server/utils/owner-auth";
import { toPublicOwnerStatus, updateOwnerStatus } from "#server/utils/owner-status";
import { publishOwnerStatus } from "#server/utils/realtime";
import { OwnerHeartbeatSchema } from "#server/utils/schemas";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "#shared/constants";

export default defineTypedApiHandler(
  {
    body: OwnerHeartbeatSchema,
    description: "桌面助手心跳",
    guard: requireOwnerAgent,
  },
  async (event, { body }) => {
    setHeader(event, "Cache-Control", PRIVATE_NO_STORE_CACHE_CONTROL);

    const result = await updateOwnerStatus(
      {
        state: body.state,
        activity: body.activity,
        activitySource: body.activitySource,
      },
      { sessionId: body.sessionId, deviceName: body.deviceName, claim: body.claim },
    );
    if (!result.accepted) {
      const owner = result.ownerDeviceName ? `（${result.ownerDeviceName}）` : "";
      throw createError({ statusCode: 409, message: `已被另一台设备${owner}接管` });
    }
    publishOwnerStatus();

    return {
      success: true,
      data: {
        status: toPublicOwnerStatus(result.row),
      },
    };
  },
);
