import handleLike from "#server/api/contents/likes/[cid].post";
import { isMiniFakeDataEnabled } from "#server/utils/mini-fake-data";

export default defineEventHandler(event => {
  setHeader(event, "Cache-Control", "private, no-store");
  if (isMiniFakeDataEnabled()) throw createError({ statusCode: 404, message: "文章不存在" });
  return handleLike(event);
});
