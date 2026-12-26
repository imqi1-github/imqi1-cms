import { getUser } from "#server/lib/auth";
import { validateCsrfToken } from "#server/utils/csrf";
import { revokeTrustedDevices } from "#server/utils/trusted-device";
import { logAdminAudit } from "#server/utils/audit";

/** 后台：批量撤回已信任设备（POST，CSRF 走 body csrfToken） */
export default defineEventHandler(async event => {
  const user = await getUser(event);
  if (!user) {
    throw createError({ statusCode: 401, message: "未登录" });
  }

  const body = (await readBody(event)) ?? {};
  const { ids, csrfToken } = body;

  if (!validateCsrfToken(event, csrfToken)) {
    throw createError({ statusCode: 403, message: "CSRF token 验证失败，请刷新页面重试" });
  }

  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    throw createError({ statusCode: 400, message: "请选择要撤回的设备" });
  }

  // 严格校验每个元素为正整数，去重后再删；非法/空数组一律 400，避免误删非目标记录
  const idList = Array.from(
    new Set(
      ids.filter((id): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0),
    ),
  );
  if (idList.length === 0) {
    throw createError({ statusCode: 400, message: "设备 ID 无效" });
  }

  try {
    const n = await revokeTrustedDevices(idList, user.uid);
    if (n === 0) {
      throw createError({ statusCode: 404, message: "所选设备不存在或已被撤回" });
    }
    await logAdminAudit({
      actor: { uid: user.uid, name: user.name },
      action: "2fa.untrust-device",
      target: { type: "trusted-device-batch", id: idList.join(",") },
    });
    return { success: true, count: n };
  } catch (error) {
    // 带 statusCode 的错误（400/403/404）原样抛出，别被统一吞成 500
    if (error && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error("[batch-delete] 批量撤回设备失败", error);
    throw createError({ statusCode: 500, message: "批量撤回失败" });
  }
});
