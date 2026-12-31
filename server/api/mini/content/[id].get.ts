import type { MiniContentDetail, MiniContentDetailResponse } from "#server/types/apis/mini";
import { parseCovers } from "#server/utils/covers";
import { formatRelativeTime, toAbsoluteUrl } from "#server/utils/mini";
import { isMiniFakeDataEnabled, MINI_FAKE_CONTENT, MINI_FAKE_CONTENT_ID, miniCommentsEnabled } from "#server/utils/mini-fake-data";
import { prisma } from "#server/utils/prisma";

export default defineEventHandler(async event => {
  const idParam = getRouterParam(event, "id");
  const id = Number(idParam);

  if (!idParam || !Number.isInteger(id) || id <= 0) {
    throw createError({
      statusCode: 400,
      message: "文章 id 不合法",
    });
  }

  try {
    // 审核模式：只认那一篇占位文章，其他 id 与真实场景一样 404
    if (isMiniFakeDataEnabled()) {
      if (id !== MINI_FAKE_CONTENT_ID) {
        throw createError({ statusCode: 404, message: "文章不存在" });
      }
      return { success: true, data: MINI_FAKE_CONTENT } satisfies MiniContentDetailResponse;
    }

    // 返回 Markdown 原文，由小程序端自行解析（前台详情页返回的是已渲染 HTML，
    // 但小程序无法使用 v-html，故此处保留原文交给端上轻量解析器）。
    const content = await prisma.contents.findFirst({
      where: { cid: id, type: 0, status: 1 },
      select: {
        cid: true,
        title: true,
        desc: true,
        content: true,
        covers: true,
        create_time: true,
        contentrelations: {
          where: { metas: { type: "category" } },
          select: {
            metas: {
              select: { mid: true, name: true, slug: true },
            },
          },
        },
      },
    });

    if (!content) {
      throw createError({
        statusCode: 404,
        message: "文章不存在",
      });
    }

    const requestUrl = getRequestURL(event);
    // 全部封面转绝对地址并保留标题（desc）；cover 保留首图地址，兼容仅需单封面的场景
    const covers = parseCovers(content.covers).map(item => ({
      url: toAbsoluteUrl(item.url, requestUrl.origin),
      title: item.desc,
    }));

    const categories = content.contentrelations
      .map(relation => relation.metas)
      .filter((meta): meta is NonNullable<typeof meta> => Boolean(meta))
      .map(meta => ({
        mid: meta.mid,
        name: meta.name,
        slug: meta.slug ?? "",
      }));

    const data: MiniContentDetail = {
      id: content.cid,
      title: content.title,
      description: content.desc ?? "",
      content: content.content ?? "",
      cover: covers[0]?.url ?? "",
      covers,
      categories,
      publishedAt: formatRelativeTime(content.create_time),
      created: content.create_time.toISOString(),
      commentEnabled: miniCommentsEnabled(),
    };

    return {
      success: true,
      data,
    } satisfies MiniContentDetailResponse;
  } catch (error) {
    if (error && typeof error === "object" && "statusCode" in error) {
      throw error;
    }

    console.error(error);
    throw createError({
      statusCode: 500,
      message: "获取小程序文章详情失败",
    });
  }
});
