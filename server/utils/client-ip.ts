import type { H3Event } from "h3";

import { matchIpPattern } from "./ip-match";

/**
 * 解析客户端 IP。
 *
 * 安全前提：只信「受信代理」转发来的头；非受信对端一律忽略 x-real-ip / x-forwarded-for，
 * 直接用 socket 地址。否则任意客户端可伪造这些头绕过限流键 / 伪造评论入库 IP。
 *
 * 受信判定：对端 IP 为 loopback（本仓库生成式 nginx 就是本机反代，event.context.clientAddress 会是 127.0.0.1/::1），
 * 或在 `TRUSTED_PROXY` 环境变量白名单（逗号分隔，支持单个 IP 或 CIDR 网段，如 `172.16.0.0/12`）。
 *
 * 部署注意：若站点挂在**非 loopback** 的反代（云 LB / docker 网桥 / 远程 nginx）之后，
 * 必须把该反代地址（或所在网段）加入 `TRUSTED_PROXY`，否则头被忽略、所有访客 IP 塌缩成反代 IP
 * （评论入库 IP、足迹去重、限流键全部合并成同一个）。Docker 端口映射下容器看到的对端是网桥网关
 * （如 172.26.0.1），不是 loopback；而网段由 docker 动态分配、通不过固定 IP 匹配，故建议直接写网段。
 */
function normalizeIp(v: string): string {
  return v.trim().toLowerCase();
}

function isLoopback(ip: string): boolean {
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1" || /^127\./.test(ip);
}

function isTrustedProxy(peer: string): boolean {
  if (!peer) return false;
  if (isLoopback(peer)) return true;
  return (process.env.TRUSTED_PROXY || "")
    .split(",")
    .map(s => normalizeIp(s))
    .filter(Boolean)
    .some(entry => matchIpPattern(peer, entry));
}

type HeaderReader = (name: string) => string | null | undefined;

/** x-forwarded-for 最右非 unknown 段（右段由最近可信代理追加，左段可被客户端伪造） */
function resolveForwardedIp(readHeader: HeaderReader): string {
  const xff = readHeader("x-forwarded-for");
  if (typeof xff !== "string" || xff.trim().length === 0) return "unknown";
  const parts = xff.split(",");
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = (parts[i] ?? "").trim();
    if (p.length > 0 && p.toLowerCase() !== "unknown") {
      return normalizeIp(p);
    }
  }
  return "unknown";
}

/** HTTP 与 WebSocket 升级请求共用；headers 读取器按运行环境注入 */
export function resolveClientIp(rawPeer: string | null | undefined, readHeader: HeaderReader): string {
  const peer = normalizeIp(rawPeer ?? "");

  // 非受信对端（如 node 直连暴露）：头可能被伪造，直接用对端地址，丢弃代理头
  if (!isTrustedProxy(peer)) {
    // 取不到对端地址（Nitro dev 走 unix socket）时无从判断头是否可信：开发环境取代理回传的最右段便于本地联调，其余一律 unknown
    return peer || (import.meta.dev ? resolveForwardedIp(readHeader) : "unknown");
  }

  // 受信代理：沿用 x-real-ip → x-forwarded-for 最右段 → 对端 的回退链
  // （右段由最近可信代理追加，左段可被客户端伪造）
  const realIp = readHeader("x-real-ip");
  if (typeof realIp === "string" && realIp.trim().length > 0) {
    return normalizeIp(realIp);
  }

  const forwarded = resolveForwardedIp(readHeader);
  return forwarded === "unknown" ? peer || "unknown" : forwarded;
}

export function getClientIp(event: H3Event): string {
  // 回源校验通过后由 origin-verify 中间件写入的 EO-Connecting-IP：来源已确认，优先于代理转发头
  const verified = event.context.originVerifiedClientIp;
  if (typeof verified === "string" && verified) return verified;
  return resolveClientIp(event.context.clientAddress ?? event.node.req.socket.remoteAddress, name => getHeader(event, name));
}
