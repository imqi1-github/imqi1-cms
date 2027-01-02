import { buildUrlKeys, hasSharedUrlKey } from "#server/utils/cover-keys";
import { PAGE_MAX, CONTENT_PAGE_SIZE_MAX, CONTENT_PAGE_SIZE_DEFAULT } from "#shared/constants";
import type { MiniCategoryContent, MiniCategoryContentsResponse } from "#server/types/apis/mini";
import { parseCovers } from "#server/utils/covers";
import { normalizeAttachmentMetadata } from "#server/utils/attachmentMetadata";
import { formatRelativeTime, toAbsoluteUrl } from "#server/utils/mini";
import { isMiniFakeDataEnabled, MINI_FAKE_CATEGORY, MINI_FAKE_CATEGORY_CONTENT } from "#server/utils/mini-fake-data";
import { prisma } from "#server/utils/prisma";

export default defineEventHandler(async event => {
  const categorySlug = getRouterParam(event, "slug");
  const query = getQuery(event);

  if (!categorySlug) {
    throw createError({
      statusCode: 400,
      message: "分类 slug 不能为空",
    });
  }

  const page = Math.min(PAGE_MAX, Math.max(1, parseInt(String(query.page), 10) || 1));
  const pageSize = Math.max(1, Math.min(CONTENT_PAGE_SIZE_MAX, parseInt(String(query.pageSize), 10) || CONTENT_PAGE_SIZE_DEFAULT));
  const skip = (page - 1) * pageSize;

  try {
    // 审核模式：只认占位分类（内含那篇占位文章），其他 slug 与真实场景一样 404
    if (isMiniFakeDataEnabled()) {
      if (categorySlug !== MINI_FAKE_CATEGORY.slug) {
        throw createError({ statusCode: 404, message: "分类不存在" });
      }
      return {
        success: true,
        data: {
          category: { ...MINI_FAKE_CATEGORY },
          contents: [MINI_FAKE_CATEGORY_CONTENT],
          pagination: { page, pageSize, total: 1, totalPages: 1 },
        },
      } satisfies MiniCategoryContentsResponse;
    }

    const category = await prisma.metas.findUnique({
      where: { slug: categorySlug, type: "category" },
      select: { mid: true, name: true, slug: true, desc: true },
    });

    if (!category) {
      throw createError({
        statusCode: 404,
        message: "分类不存在",
      });
    }

    const contentWhere = {
      metas: { slug: categorySlug, type: "category" },
      content: { type: 0, status: 1 },
    };

    const total = await prisma.contentrelations.count({ where: contentWhere });

    const requestUrl = getRequestURL(event);
    const relations = await prisma.contentrelations.findMany({
      where: contentWhere,
      include: {
        content: {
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
            attachments: {
              where: { attachment: { type: "image" } },
              select: {
                attachment: {
                  select: { url: true, metadata: true },
                },
              },
            },
          },
        },
      },
      orderBy: {
        content: { create_time: "desc" },
      },
      skip,
      take: pageSize,
    });

    const contents: MiniCategoryContent[] = relations.map(relation => {
      const content = relation.content;

      const attachmentMetadata = content.attachments.map(item => ({
        keys: buildUrlKeys(item.attachment.url),
        metadata: normalizeAttachmentMetadata(item.attachment.metadata),
      }));

      const covers = parseCovers(content.covers);
      const firstCover = covers[0];
      const coverCount = covers.length;
      let coverWidth = firstCover?.width ?? null;
      let coverHeight = firstCover?.height ?? null;

      if (firstCover && (!coverWidth || !coverHeight)) {
        const coverKeys = buildUrlKeys(firstCover.url);
        const matched = attachmentMetadata.find(item => hasSharedUrlKey(item.keys, coverKeys));
        if (matched) {
          coverWidth = matched.metadata.width;
          coverHeight = matched.metadata.height;
        }
      }

      return {
        id: content.cid,
        title: content.title,
        cover: toAbsoluteUrl(firstCover?.url ?? "", requestUrl.origin),
        coverCount,
        manyCovers: Boolean(content.many_covers),
        travelCount: content.travels?.length ?? 0,
        coverWidth,
        coverHeight,
        publishedAt: formatRelativeTime(content.create_time),
        created: content.create_time.toISOString(),
      };
    });

    return {
      success: true,
      data: {
        category: {
          mid: category.mid,
          name: category.name,
          slug: category.slug ?? categorySlug,
          desc: category.desc,
        },
        contents,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
        },
      },
    } satisfies MiniCategoryContentsResponse;
  } catch (error) {
    if (error && typeof error === "object" && "statusCode" in error) {
      throw error;
    }

    console.error(error);
    throw createError({
      statusCode: 500,
      message: "获取小程序分类文章失败",
    });
  }
});
