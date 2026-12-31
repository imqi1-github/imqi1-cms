import { parseCovers } from "#server/utils/covers";
import { prisma } from "#server/utils/prisma";

export default defineEventHandler(async () => {
  try {
    // 获取所有已发布的页面
    const pages = await prisma.contents.findMany({
      where: {
        type: 1, // 1: 页面
        status: 1, // 已发布
      },
      orderBy: { cid: "asc" },
      select: {
        cid: true,
        title: true,
        slug: true,
      },
    });

    // 获取所有分类
    const categories = await prisma.metas.findMany({
      where: {
        type: "category",
      },
      orderBy: { mid: "asc" },
      select: {
        mid: true,
        name: true,
        slug: true,
      },
    });

    // 单次查询取所有分类下的已发布文章关系（避免按分类逐个 findMany 的 N+1），
    // 按 cid 降序拉取后在内存按分类分组，每类截断最近 5 篇
    const categoryMids = categories.map(c => c.mid);
    const relations =
      categoryMids.length > 0
        ? await prisma.contentrelations.findMany({
            where: {
              mid: { in: categoryMids },
              content: {
                type: 0, // 文章
                status: 1, // 已发布
              },
            },
            orderBy: { cid: "desc" },
            select: {
              mid: true,
              content: {
                select: {
                  cid: true,
                  title: true,
                  slug: true,
                  create_time: true,
                  covers: true,
                  many_covers: true,
                  // 关联的启用地点数（图标角标用）
                  travels: {
                    where: { travel: { enabled: true } },
                    select: { travel_id: true },
                  },
                },
              },
            },
          })
        : [];

    const CONTENTS_PER_CATEGORY = 5;
    // 逐字段构造公开响应（字段白名单）：只暴露角标需要的数量，不返回封面原文/关联行
    const items = relations.map(({ mid, content }) => {
      const coverCount = parseCovers(content.covers).length;
      const extraCovers = Boolean(content.many_covers) && coverCount > 1 ? coverCount - 1 : 0;
      return {
        mid,
        content: {
          cid: content.cid,
          title: content.title,
          slug: content.slug,
          create_time: content.create_time,
          travelCount: content.travels?.length ?? 0,
          extraCovers,
        },
      };
    });
    const contentsByMid = new Map<number, (typeof items)[number]["content"][]>();
    for (const item of items) {
      const bucket = contentsByMid.get(item.mid);
      if (bucket) {
        if (bucket.length < CONTENTS_PER_CATEGORY) bucket.push(item.content);
      } else {
        contentsByMid.set(item.mid, [item.content]);
      }
    }

    // mid 仅用于内部归组，不随公开响应返回（字段白名单，见 categories.get.ts 注释）
    const categoriesWithContents = categories.map(({ mid, ...category }) => ({
      ...category,
      contents: contentsByMid.get(mid) ?? [],
    }));

    return {
      success: true,
      data: {
        pages,
        categories: categoriesWithContents,
      },
    };
  } catch (error) {
    console.error(error);
    throw createError({
      statusCode: 500,
      message: "获取站点地图失败",
    });
  }
});
