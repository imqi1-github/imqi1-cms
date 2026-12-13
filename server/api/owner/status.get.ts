import { setHeader } from "h3";

import { defineTypedApiHandler } from "#server/types/typedApi";
import { ownerAgentTokenConfigured } from "#server/utils/owner-auth";
import { getPublicOwnerStatus } from "#server/utils/owner-status";

export default defineTypedApiHandler(
  { description: "获取站主当前状态" },
  async event => {
    // 状态是实时数据，浏览器/边缘都不得缓存
    setHeader(event, "Cache-Control", "private, no-store, max-age=0");

    // 未配置桌面助手令牌时视为该功能未启用，前台据此不渲染状态胶囊
    return {
      success: true,
      data: ownerAgentTokenConfigured() ? await getPublicOwnerStatus() : null,
    };
  },
);
