import { prisma, isPrismaNotFoundError } from "#server/utils/prisma";
import { getUser } from "#server/lib/auth";
import { validateCsrfToken } from "#server/utils/csrf";
import { invalidateContentCaches } from "#server/utils/content-cache";
import { metaContentPaths } from "#server/utils/content-urls";
import { CSRF_HEADER, CATEGORY_CACHE_ROUTES } from "#shared/constants";
import { logAdminAudit } from "#server/utils/audit";

export default defineEventHandler(async event => {
  // 验证用户登录
  const user = await getUser(event);

  if (!user) {
    throw createError({
      statusCode: 401,
      message: "请先登录",
    });
  }

  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({
      statusCode: 400,
      message: "缺少分类 ID",
    });
  }

  // CSRF 验证 - 从请求头获取（避免 token 进入 URL 被日志/Referer 记录）
  const csrfToken = getHeader(event, CSRF_HEADER) as string;
  if (!validateCsrfToken(event, csrfToken)) {
    throw createError({
      statusCode: 403,
      message: "CSRF token 验证失败，请刷新页面重试",
    });
  }

  const categoryId = Number(id);
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    throw createError({
      statusCode: 400,
      message: "无效的分类 ID",
    });
  }

  try {
    // 删除后关系已迁移，文章 URL 必须删除前算好（旧分类 slug 下的地址会 404）
    const categoryBeforeDelete = await prisma.metas.findFirst({
      where: { mid: categoryId, type: "category" },
      select: { slug: true },
    });
    const contentPaths = await metaContentPaths(
      categoryId,
      categoryBeforeDelete?.slug ? `/category/${encodeURIComponent(categoryBeforeDelete.slug)}` : null,
    );

    // 整个迁移+删除序列包进事务：中途任何一步失败可回滚，避免「部分文章已迁到目标分类、主类却没删」不一致
    await prisma.$transaction(async tx => {
      // 串行化并发删除：先对全部分类行加排他锁（SELECT ... FOR UPDATE），
      // 把「至少保留一个分类」的计数与删除放进同一临界区，杜绝两个并发删除把分类删到 0。
      await tx.$queryRaw`SELECT mid FROM "metas" WHERE type = 'category' FOR UPDATE`;

      // 检查分类总数，至少保留一个分类（在事务锁内判定，避免 TOCTOU）
      const categoryCount = await tx.metas.count({ where: { type: "category" } });

      if (categoryCount <= 1) {
        throw createError({
          statusCode: 400,
          message: "至少需要保留一个分类",
        });
      }

      // 获取要删除的分类 —— 必须限定 type='category'，否则传 tag 的 mid 会把 tag 当分类删掉并误迁其文章
      const categoryToDelete = await tx.metas.findFirst({
        where: { mid: categoryId, type: "category" },
      });

      if (!categoryToDelete) {
        throw createError({
          statusCode: 404,
          message: "分类不存在",
        });
      }

      // 获取该分类下的所有文章关联
      const contentrelations = await tx.contentrelations.findMany({
        where: { mid: categoryId },
        select: { cid: true },
      });

      // 如果有关联文章，需要转移到其他分类
      if (contentrelations.length > 0) {
        // 获取第一个可用的目标分类（不是要删除的分类）
        const targetCategory = await tx.metas.findFirst({
          where: {
            type: "category",
            mid: { not: categoryId },
          },
          select: { mid: true },
        });

        if (!targetCategory) {
          throw createError({
            statusCode: 400,
            message: "没有可用的目标分类进行转移",
          });
        }

        // 获取每个文章当前的所有分类
        for (const relation of contentrelations) {
          // 检查该文章是否还有其他分类
          const otherRelations = await tx.contentrelations.findMany({
            where: {
              cid: relation.cid,
              mid: { not: categoryId },
              metas: { type: "category" },
            },
          });

          // 如果文章没有其他分类了，创建新的关联到目标分类
          if (otherRelations.length === 0) {
            await tx.contentrelations.create({
              data: {
                cid: relation.cid,
                mid: targetCategory.mid,
              },
            });
          }
        }

        // 删除原分类的所有关联关系
        await tx.contentrelations.deleteMany({
          where: { mid: categoryId },
        });
      }

      // 删除分类
      await tx.metas.delete({
        where: { mid: categoryId },
      });
    });

    // 分类变更 → 立即失效首页/分类/内容/归档 ISR 缓存（best-effort）
    void invalidateContentCaches({ routes: CATEGORY_CACHE_ROUTES, contentPaths: contentPaths ?? [] }).catch(err =>
      console.error("[cache] 分类删除失效缓存失败", err),
    );

    await logAdminAudit({
      actor: { uid: user.uid, name: user.name },

      action: "category.delete",

      target: { type: "category", id: categoryId },
    });

    return { success: true };
  } catch (error) {
    // 如果是我们抛出的错误，直接传递
    if (error instanceof Error && "statusCode" in error) {
      throw error;
    }
    // Prisma 删除/更新单条不存在记录 → P2025，映射为 404（预检与 delete 间存在并发窗口）
    if (isPrismaNotFoundError(error)) {
      throw createError({
        statusCode: 404,
        message: "分类不存在",
      });
    }

    // 记录详细的错误信息
    console.error(error);

    throw createError({
      statusCode: 500,
      message: "删除分类失败",
    });
  }
});
