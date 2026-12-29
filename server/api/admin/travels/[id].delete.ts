import { prisma, isPrismaNotFoundError } from "#server/utils/prisma";
import { getUser } from "#server/lib/auth";
import { validateCsrfToken } from "#server/utils/csrf";
import { invalidateContentCaches } from "#server/utils/content-cache";
import { CSRF_HEADER, TRAVEL_CACHE_ROUTES } from "#shared/constants";

export default defineEventHandler(async event => {
  // 验证用户登录
  const user = await getUser(event);

  if (!user) {
    throw createError({
      statusCode: 401,
      message: "请先登录",
    });
  }

  const id = Number(getRouterParam(event, "id"));

  if (!Number.isInteger(id) || id <= 0) {
    throw createError({
      statusCode: 400,
      message: "缺少地点 ID",
    });
  }

  // CSRF 验证 - 从请求头获取（避免 token 进入 URL 被日志/Referer 记录）
  // 置于 try 之外，避免 403 被下面的 catch 吞成 500
  const csrfToken = getHeader(event, CSRF_HEADER);
  if (!validateCsrfToken(event, csrfToken)) {
    throw createError({
      statusCode: 403,
      message: "CSRF token 验证失败，请刷新页面重试",
    });
  }

  try {
    // 删除前的关联文章：文章页渲染了地点信息，删除后要失效
    const oldCids = (
      (await prisma.contenttravels.findMany({
        where: { travel_id: id },
        select: { cid: true },
      })) ?? []
    ).map(row => row.cid);

    await prisma.travels.delete({
      where: { id },
    });
    // 旅行足迹变更 → 立即失效首页/地图/关于 ISR 缓存（best-effort）
    void invalidateContentCaches({ routes: TRAVEL_CACHE_ROUTES, contentCids: oldCids }).catch(err =>
      console.error("[cache] 旅行删除失效缓存失败", err),
    );
    return { success: true };
  } catch (error) {
    // 删除不存在的地点（预期 404，先于 console.error，免得打印预期 4xx 堆栈）
    if (isPrismaNotFoundError(error)) {
      throw createError({ statusCode: 404, message: "旅行地点不存在" });
    }
    console.error(error);
    throw createError({
      statusCode: 500,
      message: "删除旅行地点失败",
    });
  }
});
