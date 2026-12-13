import { defineAdminEventHandler } from "#server/utils/admin-handler";
import { ownerAgentTokenConfigured } from "#server/utils/owner-auth";
import { getPublicOwnerStatus } from "#server/utils/owner-status";

export default defineAdminEventHandler(
  async () => {
    const status = await getPublicOwnerStatus();
    return { status, agentTokenConfigured: ownerAgentTokenConfigured() };
  },
  { csrf: false },
);
