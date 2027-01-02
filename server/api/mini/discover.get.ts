import type { MiniDiscoverItem, MiniDiscoverResponse } from "#server/types/apis/mini";
import { prisma } from "#server/utils/prisma";
import { parseCovers } from "#server/utils/covers";
import { formatRelativeTime, getPhotoCategoryMid, toAbsoluteUrl } from "#server/utils/mini";
import { isMiniFakeDataEnabled, MINI_FAKE_CONTENT } from "#server/utils/mini-fake-data";
import { CONTENT_PAGE_SIZE_DEFAULT, PAGE_MAX } from "#shared/constants";

export default defineEventHandler(async event => {
  const query = getQuery(event);
  const random = query.random === "1";
  const tag = Number(query.tag);
  const q = typeof query.q === "string" ? query.q.trim() : "";
  const page = Number(query.page ?? 1);
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    page > PAGE_MAX ||
    q.length > 80 ||
    (!random && !q && (!Number.isInteger(tag) || tag <= 0 || tag > 2147483647))
  ) {
    throw createError({ statusCode: 400, message: "搜索参数无效" });
  }
  if (random) setHeader(event, "Cache-Control", "no-store");

  try {
    if (isMiniFakeDataEnabled()) {
      const { id, title, publishedAt, content, description, cover, covers, manyCovers, travels } = MINI_FAKE_CONTENT;
      const match = random || (page === 1 && q && [title, description, content].some(value => value.includes(q)));
      const items: MiniDiscoverItem[] = match
        ? [
            {
              id,
              title,
              cover,
              coverCount: covers.length,
              manyCovers,
              travelCount: travels.length,
              publishedAt,
              photo: false,
              snippet: description,
            },
          ]
        : [];
      return { success: true, data: { items, more: false } } satisfies MiniDiscoverResponse;
    }

    // Prisma 的 contains 在 PostgreSQL 上使用 LIKE，按字面匹配通配符。
    const contains = q.replace(/[\\%_]/g, "\\$&");
    const where = {
      type: 0,
      status: 1,
      ...(random
        ? {}
        : q
          ? { OR: [{ title: { contains } }, { desc: { contains } }, { content: { contains } }] }
          : { contentrelations: { some: { mid: tag, metas: { type: "tag" } } } }),
    };
    const size = random ? 1 : CONTENT_PAGE_SIZE_DEFAULT;
    const skip = random ? Math.floor(Math.random() * (await prisma.contents.count({ where }))) : (page - 1) * size;
    const photoMid = await getPhotoCategoryMid();
    const requestUrl = getRequestURL(event);
    const rows = await prisma.contents.findMany({
      where,
      skip,
      take: random ? 1 : size + 1,
      orderBy: [{ create_time: "desc" }, { cid: "desc" }],
      select: {
        cid: true,
        title: true,
        desc: true,
        content: Boolean(q),
        covers: true,
        many_covers: true,
        create_time: true,
        contentrelations: { where: { mid: photoMid ?? -1 }, select: { mid: true } },
        travels: {
          where: { travel: { enabled: true } },
          select: { travel_id: true },
        },
      },
    });
    const items = rows.slice(0, size).map((row): MiniDiscoverItem => {
      const covers = parseCovers(row.covers ?? "");
      const source = q && !row.desc?.includes(q) && row.content?.includes(q) ? row.content : (row.desc ?? "");
      const start = Math.max(0, source.indexOf(q) - 32);
      return {
        id: row.cid,
        title: row.title,
        cover: toAbsoluteUrl(covers[0]?.url ?? "", requestUrl.origin),
        coverCount: covers.length,
        manyCovers: Boolean(row.many_covers),
        travelCount: row.travels?.length ?? 0,
        publishedAt: formatRelativeTime(row.create_time),
        photo: row.contentrelations.length > 0,
        snippet: (start ? "…" : "") + source.slice(start, start + 140).replace(/\s+/g, " "),
      };
    });
    return { success: true, data: { items, more: rows.length > size } } satisfies MiniDiscoverResponse;
  } catch (error) {
    if (error instanceof Error && "statusCode" in error) throw error;
    console.error(error);
    throw createError({ statusCode: 500, message: "获取小程序文章列表失败" });
  }
});
