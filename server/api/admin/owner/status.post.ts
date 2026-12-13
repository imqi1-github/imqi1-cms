import { createError, readBody } from "h3";

import { defineAdminEventHandler } from "#server/utils/admin-handler";
import { toPublicOwnerStatus, updateOwnerStatus } from "#server/utils/owner-status";
import { OwnerHeartbeatSchema } from "#server/utils/schemas";

export default defineAdminEventHandler(async event => {
  const parsed = OwnerHeartbeatSchema.safeParse(await readBody(event));
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: "状态参数不合法" });
  }

  const row = await updateOwnerStatus({
    state: parsed.data.state,
    activity: parsed.data.activity,
    activitySource: parsed.data.activitySource,
  });
  return { success: true, status: toPublicOwnerStatus(row) };
});
