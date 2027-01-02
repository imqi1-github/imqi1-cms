import type { MiniTag, MiniTagsResponse } from "#server/types/apis/mini";
import { prisma } from "#server/utils/prisma";
import { isMiniFakeDataEnabled } from "#server/utils/mini-fake-data";

export default defineEventHandler(async () => {
  if (isMiniFakeDataEnabled()) return { success: true, data: [] } satisfies MiniTagsResponse;

  try {
    const tags = await prisma.metas.findMany({
      where: { type: "tag" },
      select: {
        mid: true,
        name: true,
        _count: { select: { contentrelations: { where: { content: { type: 0, status: 1 } } } } },
      },
      orderBy: { name: "asc" },
    });
    const data: MiniTag[] = tags
      .map(tag => ({ mid: tag.mid, name: tag.name, count: tag._count.contentrelations }))
      .filter(tag => tag.count > 0)
      .sort((a, b) => b.count - a.count);
    return { success: true, data } satisfies MiniTagsResponse;
  } catch (error) {
    console.error(error);
    throw createError({ statusCode: 500, message: "获取小程序标签列表失败" });
  }
});
