/**
 * IP 归属地（qqwry 形如「中国-辽宁-沈阳-沈河区」）→ 评论卡片展示用的单个地名：
 * 取城市，没有城市取省份，并剥掉行政后缀。公开评论区与后台评论列表共用。
 */
export function formatCommentLocation(location: string): string {
  if (!location) return "";

  // 境外/国家级 IP 只有「中国」时保底显示「中国」
  const loc = location.replace(/^中国[–—-]?/, "");
  if (!loc.trim() && location.startsWith("中国")) return "中国";

  const parts = loc
    .split(/[–—-]/)
    .map(p => p.trim())
    .filter(p => p);
  if (parts.length === 0) return "";

  const result = parts.length >= 2 ? (parts[1] ?? "") : (parts[0] ?? "");

  // 「特别行政区」要先于普通「区」后缀处理，否则「香港特别行政区」会被剥成「香港特别行政」；
  // 负向断言跳过「特区」结尾，避免「香港特区」再被剥成「香港特」
  return result
    .replace(/(特别行政区)$/g, "特区")
    .replace(/(?<!特)(市|县|镇|乡|街道|地区|开发区|高新区|新区|新城|自治区|自治州|盟|旗|区)$/g, "");
}
