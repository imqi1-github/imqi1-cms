import { prisma } from "#server/utils/prisma";
import { parseChangelogContent } from "#server/utils/changelog";
import { isMiniFakeDataEnabled } from "#server/utils/mini-fake-data";
import type { MiniChangelogGroup, MiniChangelogsResponse } from "#server/types/apis/mini";
import { PAGE_MAX } from "#shared/constants";

/** 每页更新日志条数（按月分组后同月可跨页，端上按年月合并） */
const CHANGELOG_PAGE_SIZE = 10;

export default defineEventHandler(async event => {
  const query = getQuery(event);
  const page = Number(query.page ?? 1);
  if (!Number.isInteger(page) || page < 1 || page > PAGE_MAX) {
    throw createError({ statusCode: 400, message: "分页参数无效" });
  }

  try {
    // 审核模式：更新日志整体置空
    if (isMiniFakeDataEnabled()) {
      return { success: true, data: { groups: [], more: false } } satisfies MiniChangelogsResponse;
    }

    // 与主站 /api/changelogs 同源，按时间倒序分页取更新日志
    const rows = await prisma.changelogs.findMany({
      orderBy: [{ create_time: "desc" }, { id: "desc" }],
      skip: (page - 1) * CHANGELOG_PAGE_SIZE,
      take: CHANGELOG_PAGE_SIZE + 1,
      select: {
        id: true,
        content: true,
        create_time: true,
      },
    });
    const more = rows.length > CHANGELOG_PAGE_SIZE;
    const changelogs = rows.slice(0, CHANGELOG_PAGE_SIZE);

    // 解析 content（JSON 条目数组）为纯文本条目，小程序端直接展示不走 markdown
    const parsed = changelogs.map(log => ({
      id: log.id,
      createTime: log.create_time.toISOString(),
      entries: parseChangelogContent(log.content),
    }));

    // 按月份分组（最近月份在前）
    const grouped = new Map<string, MiniChangelogGroup>();
    for (const log of parsed) {
      const date = new Date(log.createTime);
      const year = date.getFullYear();
      const month = date.getMonth() + 1;
      const key = `${year}-${String(month).padStart(2, "0")}`;

      let group = grouped.get(key);
      if (!group) {
        group = { year, month, logs: [] };
        grouped.set(key, group);
      }
      group.logs.push(log);
    }

    const data = [...grouped.values()].sort((a, b) => {
      if (a.year !== b.year) return b.year - a.year;
      return b.month - a.month;
    });

    return {
      success: true,
      data: { groups: data, more },
    } satisfies MiniChangelogsResponse;
  } catch (error) {
    console.error(error);
    throw createError({
      statusCode: 500,
      message: "获取小程序更新日志失败",
    });
  }
});
