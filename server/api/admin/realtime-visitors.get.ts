import { getUser } from "#server/lib/auth";
import { buildVisitorDetails } from "#server/utils/realtime";

/**
 * 后台在线访客明细（含真实 IP）。
 * 只读接口、无副作用，故不需要 CSRF；登录校验由 getUser 兜。
 */
export default defineEventHandler(async event => {
  const user = await getUser(event);

  if (!user) {
    throw createError({
      statusCode: 401,
      message: "请先登录",
    });
  }

  return { visitors: buildVisitorDetails() };
});
