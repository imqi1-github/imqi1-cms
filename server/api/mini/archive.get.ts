import type { MiniArchiveMonthGroup, MiniArchiveContent, MiniArchiveResponse } from "#server/types/apis/mini";
import { isMiniFakeDataEnabled, MINI_FAKE_ARCHIVE } from "#server/utils/mini-fake-data";
import { prisma } from "#server/utils/prisma";
import { PAGE_MAX } from "#shared/constants";

/** 每页文章数（按月分组后同月可跨页，端上按月份标题合并） */
const ARCHIVE_PAGE_SIZE = 20;

function formatMonthTitle(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");

  return `${year} 年 ${month} 月`;
}

function formatDay(value: Date) {
  return String(value.getDate()).padStart(2, "0");
}

export default defineEventHandler(async event => {
  const query = getQuery(event);
  const page = Number(query.page ?? 1);
  if (!Number.isInteger(page) || page < 1 || page > PAGE_MAX) {
    throw createError({ statusCode: 400, message: "分页参数无效" });
  }

  try {
    // 审核模式：归档只保留那一个分组、那一篇占位文章
    if (isMiniFakeDataEnabled()) {
      const total = MINI_FAKE_ARCHIVE.reduce((sum, group) => sum + group.items.length, 0);
      return {
        success: true,
        data: { groups: page === 1 ? MINI_FAKE_ARCHIVE : [], total, more: false },
      } satisfies MiniArchiveResponse;
    }

    const where = { type: 0, status: 1 };
    const [total, rows] = await Promise.all([
      prisma.contents.count({ where }),
      prisma.contents.findMany({
        where,
        orderBy: [{ create_time: "desc" }, { cid: "desc" }],
        skip: (page - 1) * ARCHIVE_PAGE_SIZE,
        take: ARCHIVE_PAGE_SIZE + 1,
        select: {
          cid: true,
          title: true,
          create_time: true,
        },
      }),
    ]);
    const more = rows.length > ARCHIVE_PAGE_SIZE;
    const contents = rows.slice(0, ARCHIVE_PAGE_SIZE);

    const groups = contents.reduce((acc, content) => {
      const title = formatMonthTitle(content.create_time);
      const item: MiniArchiveContent = {
        id: content.cid,
        day: formatDay(content.create_time),
        title: content.title,
        created: content.create_time.toISOString(),
      };

      const group = acc[acc.length - 1]?.title === title ? acc[acc.length - 1] : null;

      if (group) {
        group.items.push(item);
      } else {
        acc.push({
          title,
          items: [item],
        });
      }

      return acc;
    }, [] as MiniArchiveMonthGroup[]);

    return {
      success: true,
      data: { groups, total, more },
    } satisfies MiniArchiveResponse;
  } catch (error) {
    console.error(error);
    throw createError({
      statusCode: 500,
      message: "获取小程序文章归档失败",
    });
  }
});
