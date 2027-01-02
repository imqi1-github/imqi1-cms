import type { MiniComment, MiniCommentsResponse } from "#server/types/apis/mini";
import { commentAvatarUrl } from "#server/utils/comment-avatar";
import { formatRelativeTime } from "#server/utils/mini";
import { miniCommentsEnabled } from "#server/utils/mini-fake-data";
import { prisma } from "#server/utils/prisma";
import { getSiteSettings } from "#server/utils/siteSettings";

// 头像走共享 util（与主站同一份拼装逻辑），端上 <image> 直连；
// 需在小程序合法域名白名单里加入所用镜像站域名（gravatar/cravatar/weavatar）。

/** 每页根评论数；子回复随所属根评论整组返回，不单独分页 */
const COMMENTS_PAGE_SIZE = 10;

export default defineEventHandler(async event => {
  // 小程序评论使用独立的构建期开关，不跟随主站后台评论开关；审核模式（miniFakeData）下也一并关闭。
  if (!miniCommentsEnabled()) {
    return {
      success: true,
      data: [],
      total: 0,
      more: false,
      requireMail: true,
      requireLink: false,
      commentEnabled: false,
    } satisfies MiniCommentsResponse;
  }

  const settings = await getSiteSettings();

  const query = getQuery(event);
  const cid = Number(query.cid);

  if (!cid || !Number.isInteger(cid) || cid <= 0) {
    throw createError({
      statusCode: 400,
      message: "缺少或非法的文章 id",
    });
  }

  const rawPage = query.page;
  const page = rawPage === undefined || rawPage === "" ? 1 : Number(rawPage);
  if (!Number.isInteger(page) || page < 1) {
    throw createError({
      statusCode: 400,
      message: "分页参数不合法",
    });
  }

  try {
    // 表单必填项、头像服务都跟随主站后台设置，与上方总开关同一次读取。
    const { commentRequireMail: requireMail, commentRequireLink: requireLink, commentAvatarService } = settings;

    // 仅取审核通过（status: 1）的评论，按时间正序，端上再自行构建树。
    const rows = await prisma.comments.findMany({
      where: { cid, status: 1 },
      orderBy: { create_time: "asc" },
      select: {
        coid: true,
        name: true,
        mail: true,
        content: true,
        create_time: true,
        parent_id: true,
      },
    });

    // 构建评论树：先建节点映射，再按 parent_id 挂到父节点 children 下。
    const nodeMap = new Map<number, MiniComment>();
    const roots: MiniComment[] = [];

    for (const row of rows) {
      nodeMap.set(row.coid, {
        id: row.coid,
        name: row.name,
        content: row.content,
        avatar: commentAvatarUrl(row.mail, commentAvatarService),
        publishedAt: formatRelativeTime(row.create_time),
        created: row.create_time.toISOString(),
        parentName: null,
        children: [],
      });
    }

    for (const row of rows) {
      const node = nodeMap.get(row.coid);
      if (!node) continue;

      if (row.parent_id) {
        const parent = nodeMap.get(row.parent_id);
        // 父评论存在（未被删除/未过审）时挂为子级，否则降级为根评论。
        if (parent) {
          node.parentName = parent.name;
          parent.children.push(node);
          continue;
        }
      }

      roots.push(node);
    }

    // 根评论按时间倒序（最新在前）；子回复保持 asc 的阅读顺序不变。
    roots.reverse();

    const start = (page - 1) * COMMENTS_PAGE_SIZE;
    const pagedRoots = roots.slice(start, start + COMMENTS_PAGE_SIZE);

    return {
      success: true,
      data: pagedRoots,
      total: rows.length,
      more: start + COMMENTS_PAGE_SIZE < roots.length,
      requireMail,
      requireLink,
      commentEnabled: true,
    } satisfies MiniCommentsResponse;
  } catch (error) {
    console.error(error);
    throw createError({
      statusCode: 500,
      message: "获取小程序评论列表失败",
    });
  }
});
