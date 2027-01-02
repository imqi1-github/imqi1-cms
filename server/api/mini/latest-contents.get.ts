import type { MiniLatestContent, MiniLatestContentsResponse } from "#server/types/apis/mini";
import { parseCovers } from "#server/utils/covers";
import { formatRelativeTime, getPhotoCategoryMid, toAbsoluteUrl } from "#server/utils/mini";
import { isMiniFakeDataEnabled, MINI_FAKE_LATEST_CONTENT } from "#server/utils/mini-fake-data";
import { prisma } from "#server/utils/prisma";

export default defineEventHandler(async event => {
  try {
    // 审核模式：不查库，只给那一篇占位文章
    if (isMiniFakeDataEnabled()) {
      return { success: true, data: [MINI_FAKE_LATEST_CONTENT] } satisfies MiniLatestContentsResponse;
    }

    const photoCategoryMid = await getPhotoCategoryMid();
    const requestUrl = getRequestURL(event);
    const contents = await prisma.contents.findMany({
      where: {
        type: 0,
        status: 1,
        ...(photoCategoryMid && {
          contentrelations: {
            none: { mid: photoCategoryMid },
          },
        }),
      },
      take: 6,
      orderBy: { create_time: "desc" },
      select: {
        cid: true,
        title: true,
        covers: true,
        many_covers: true,
        create_time: true,
        contentrelations: {
          where: { metas: { type: { in: ["category", "tag"] } } },
          select: {
            metas: { select: { name: true, slug: true, type: true } },
          },
        },
        travels: {
          where: { travel: { enabled: true } },
          select: { travel_id: true },
        },
      },
    });

    const data: MiniLatestContent[] = contents.map(content => {
      const covers = parseCovers(content.covers);
      const cover = covers[0]?.url ?? "";
      const metas = content.contentrelations.map(relation => relation.metas);

      return {
        id: content.cid,
        title: content.title,
        cover: toAbsoluteUrl(cover, requestUrl.origin),
        coverCount: covers.length,
        manyCovers: Boolean(content.many_covers),
        travelCount: content.travels?.length ?? 0,
        publishedAt: formatRelativeTime(content.create_time),
        created: content.create_time.toISOString(),
        categories: metas.filter(meta => meta.type === "category").map(meta => ({ name: meta.name, slug: meta.slug ?? "" })),
        tags: metas.filter(meta => meta.type === "tag").map(meta => meta.name),
      };
    });

    return {
      success: true,
      data,
    } satisfies MiniLatestContentsResponse;
  } catch (error) {
    // 预期 4xx 原样抛，不打印完整堆栈
    if (error instanceof Error && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    throw createError({
      statusCode: 500,
      message: "获取小程序最新文章失败",
    });
  }
});
