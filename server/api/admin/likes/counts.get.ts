import { prisma } from "#server/utils/prisma";
import { parseLikeCids } from "#server/utils/likes";
import { getUser } from "#server/lib/auth";

/**
 * GET /api/admin/likes/counts —— 后台批量查文章点赞数（含草稿）。
 *
 * 与公开接口 /api/likes/counts 的唯一区别：不过滤 content.status=1。
 * 文章撤回为草稿后历史点赞仍保留，后台列表必须如实展示，否则点赞数会变 0。
 *
 * 入参 ?cids=1,2,3 可选；不传返回全表非零项（与公开接口一致）。
 * 缓存：no-store（管理后台实时性优先，删除点赞后要立即反映）。
 */
export default defineEventHandler(async event => {
  const user = await getUser(event);
  if (!user) {
    throw createError({ statusCode: 401, message: "请先登录" });
  }

  try {
    const cids = parseLikeCids(getQuery(event).cids);

    const rows = await prisma.likes.groupBy({
      by: ["cid"],
      ...(cids.length > 0 ? { where: { cid: { in: cids } } } : {}),
      _count: { _all: true },
    });

    const data: Record<string, number> = {};
    if (cids.length > 0) for (const cid of cids) data[String(cid)] = 0;
    for (const r of rows) data[String(r.cid)] = r._count._all;

    setHeader(event, "Cache-Control", "no-store");
    return { success: true, data };
  } catch (error) {
    console.error("[admin/likes/counts] 批量查点赞数失败:", error);
    throw createError({ statusCode: 500, message: "查询点赞数失败" });
  }
});
