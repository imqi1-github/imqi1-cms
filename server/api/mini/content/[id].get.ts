import type { MiniContentDetail, MiniContentDetailResponse, MiniRelatedContent } from "#server/types/apis/mini";
import { parseCovers } from "#server/utils/covers";
import { formatRelativeTime, getPhotoCategoryMid, toAbsoluteUrl } from "#server/utils/mini";
import { isMiniFakeDataEnabled, MINI_FAKE_CONTENT, MINI_FAKE_CONTENT_ID, miniCommentsEnabled } from "#server/utils/mini-fake-data";
import { prisma } from "#server/utils/prisma";
import { siteConfig } from "~~/site.config";
import { UNCATEGORIZED_SLUG } from "#shared/constants";

/** 详情页相关文章条数 */
const RELATED_LIMIT = 3;
/** 相关文章候选池：先取稍宽范围再按共享标签数排序截取 */
const RELATED_CANDIDATE_LIMIT = 20;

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
        slug: true,
        title: true,
        desc: true,
        show_toc: true,
        content: true,
        covers: true,
        many_covers: true,
        create_time: true,
        contentrelations: {
          where: { metas: { type: { in: ["category", "tag"] } } },
          select: {
            mid: true,
            metas: {
              select: { mid: true, name: true, slug: true, type: true },
            },
          },
        },
        travels: {
          where: { travel: { enabled: true } },
          select: { travel: { select: { id: true, name: true } } },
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

    const metas = content.contentrelations
      .map(relation => relation.metas)
      .filter((meta): meta is NonNullable<typeof meta> => Boolean(meta));
    const categories = metas
      .filter(meta => meta.type === "category")
      .map(meta => ({
        mid: meta.mid,
        name: meta.name,
        slug: meta.slug ?? "",
      }));
    const tags = metas
      .filter(meta => meta.type === "tag")
      .map(meta => ({
        mid: meta.mid,
        name: meta.name,
        slug: meta.slug ?? "",
      }));
    const tagMids = metas.filter(meta => meta.type === "tag").map(meta => meta.mid);
    const travels = (content.travels ?? []).map(relation => relation.travel);

    let related: MiniRelatedContent[] = [];
    if (tagMids.length > 0) {
      // 候选池：共享任一标签的已发布文章，再按共享标签数 + 时间排序取前 N 条
      const rows =
        (await prisma.contents.findMany({
          where: {
            cid: { not: content.cid },
            type: 0,
            status: 1,
            contentrelations: { some: { mid: { in: tagMids } } },
          },
          take: RELATED_CANDIDATE_LIMIT,
          orderBy: { create_time: "desc" },
          select: {
            cid: true,
            title: true,
            covers: true,
            many_covers: true,
            create_time: true,
            travels: {
              where: { travel: { enabled: true } },
              select: { travel_id: true },
            },
            contentrelations: {
              select: {
                mid: true,
                metas: { select: { mid: true, type: true } },
              },
            },
          },
        })) ?? [];
      const photoCategoryMid = await getPhotoCategoryMid();

      related = rows
        .map(row => {
          const rowTagMids = row.contentrelations.filter(relation => relation.metas?.type === "tag").map(relation => relation.metas.mid);
          const relevance = tagMids.filter(tagMid => rowTagMids.includes(tagMid)).length;
          return { row, relevance };
        })
        .filter(item => item.relevance > 0)
        .sort((a, b) => b.relevance - a.relevance || b.row.create_time.getTime() - a.row.create_time.getTime())
        .slice(0, RELATED_LIMIT)
        .map(({ row }) => {
          const covers = parseCovers(row.covers);
          const cover = covers[0]?.url ?? "";
          const photo =
            photoCategoryMid !== undefined &&
            row.contentrelations.some(relation => relation.metas?.type === "category" && relation.metas.mid === photoCategoryMid);
          return {
            id: row.cid,
            title: row.title,
            cover: toAbsoluteUrl(cover, requestUrl.origin),
            coverCount: covers.length,
            manyCovers: Boolean(row.many_covers),
            travelCount: row.travels?.length ?? 0,
            publishedAt: formatRelativeTime(row.create_time),
            photo,
          };
        });
    }

    const primaryCategorySlug = categories[0]?.slug || UNCATEGORIZED_SLUG;
    const url = `${siteConfig.site.url}/content/${encodeURIComponent(primaryCategorySlug)}/${encodeURIComponent(content.slug || String(content.cid))}`;

    const data: MiniContentDetail = {
      id: content.cid,
      title: content.title,
      url,
      description: content.desc ?? "",
      content: content.content ?? "",
      cover: covers[0]?.url ?? "",
      covers,
      manyCovers: Boolean(content.many_covers),
      categories,
      tags,
      travels,
      related,
      publishedAt: formatRelativeTime(content.create_time),
      created: content.create_time.toISOString(),
      showToc: content.show_toc,
      likesEnabled: true,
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
