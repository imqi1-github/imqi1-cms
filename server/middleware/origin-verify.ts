/**
 * 回源校验：只响应携带 EdgeOne 回源密钥头的请求，挡住源站 IP 泄露后的直连。
 *
 * EdgeOne 免费版没有「源站防护」（回源 IP 白名单），改由规则引擎「修改 HTTP 回源请求头」
 * 以「设置」方式把 ORIGIN_VERIFY_SECRETS 之一写进请求头；这里用 timingSafeEqual 比对。
 * nginx 片段（scripts/generate-nginx-conf.ts）用同一份密钥做前置拦截，本中间件是覆盖
 * docker 直接对外映射端口的最终防线。
 *
 * 开关/头名/旁路路径在 site.config.ts 的 edgeone.originVerify，模式默认取 site.config，
 * 可被环境变量 ORIGIN_VERIFY_MODE 覆盖；
 * 未配置密钥或总开关关闭 = 不启用（dev / 裸跑不受影响）。mode=log 只记日志不拦，
 * 供首次上线确认 EO 确实带了头；enforce 下误配会让 EO 回源全部 403，边缘缓存 TTL 到期即全站不可用。
 *
 * 旁路：SSR 内部请求（x-ssr-internal-request）、Nuxt Icon 服务端接口、originVerify.bypassPaths（直连源站的健康检查）。
 * 不能按「对端是 loopback」放行：nginx 反代下所有请求对端都是 127.0.0.1，一放行就全废。
 */
import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

import { log } from "#server/utils/log";
import { NUXT_ICON_API_PREFIX, resolveOriginVerifyMode } from "#shared/constants";
import { siteConfig } from "~~/site.config";

/** 环境变量里的逗号列表 → 去空项；密钥按原文比对，不额外归一（避免改写后与 EO 控制台里的值对不上） */
function parseList(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);
}

/** 等长才可比；长度不同直接判否，不抛错 */
function secretMatches(presented: string, secret: string): boolean {
  const a = Buffer.from(presented);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default defineEventHandler(event => {
  // 开发环境不走回源校验：本地/局域网直连不带 EdgeOne 回源密钥头
  if (process.env.NODE_ENV === "development") return;

  const config = siteConfig.edgeone.originVerify;
  if (!config.enabled) return;

  const secrets = parseList(process.env.ORIGIN_VERIFY_SECRETS);
  if (secrets.length === 0) return;

  const ssrSecret = process.env.SSR_INTERNAL_REQUEST_SECRET;
  if (ssrSecret && getHeader(event, "x-ssr-internal-request") === ssrSecret) return;

  const headerName = config.header.trim().toLowerCase();
  const presented = getHeader(event, headerName) ?? "";
  const verified = secrets.some(secret => secretMatches(presented, secret));

  if (verified) {
    // EO 的 EO-Connecting-IP 不可被客户端覆盖；只有回源身份确认后它才可作为访客 IP（client-ip.ts 优先取）
    const eoClientIp = (getHeader(event, "eo-connecting-ip") ?? "").trim().toLowerCase();
    if (eoClientIp && isIP(eoClientIp)) event.context.originVerifiedClientIp = eoClientIp;
    return;
  }

  const path = (event.node.req.url ?? "").split("?")[0] ?? "";
  // Nuxt Icon 在 SSR 里经 Nitro localFetch 自请求该接口取图标，不带任何自定义头（接口只返回公开图标 SVG）
  if (path === NUXT_ICON_API_PREFIX || path.startsWith(`${NUXT_ICON_API_PREFIX}/`)) return;
  if (config.bypassPaths.includes(path)) return;

  const mode = resolveOriginVerifyMode(config.mode, process.env.ORIGIN_VERIFY_MODE);
  log.app("[origin-verify] 请求缺少或未匹配回源密钥", {
    mode,
    method: event.node.req.method,
    path: path.slice(0, 256),
    host: getHeader(event, "host"),
    peer: event.context.clientAddress,
  });
  if (mode === "log") return;

  setResponseStatus(event, 403);
  setResponseHeader(event, "Cache-Control", "no-store");
  setResponseHeader(event, "Content-Type", "text/plain; charset=utf-8");
  return "Forbidden";
});
