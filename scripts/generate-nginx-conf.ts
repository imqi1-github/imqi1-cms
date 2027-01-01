#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import dotenv from "dotenv";

import { CDN_ROOT_STATIC_DIRS, resolveOriginVerifyMode } from "../shared/constants";
import { siteConfig } from "../site.config";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

// 加载环境变量
dotenv.config({ path: path.join(ROOT_DIR, ".env"), quiet: true });

// 读取并验证必须环境变量
function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`❌ 错误: 环境变量 ${name} 必须配置，请检查 .env 文件`);
    process.exit(1);
  }
  return value;
}

const portProd = requireEnv("DEPLOY_PORT");
const serverRoot = requireEnv("DEPLOY_PROJECT_ROOT_DIR");
const siteDomain = requireEnv("DEPLOY_SITE_DOMAIN");
const edgeoneConfig = siteConfig.edgeone;
const cdnUrl = siteConfig.site.cdnUrl.trim();
const configuredCdnHost = cdnUrl.startsWith("http") ? new URL(cdnUrl).host : "";
const legacyCdnDomain = (process.env.DEPLOY_CDN_DOMAIN || "").trim();
const cdnDomain = (configuredCdnHost || legacyCdnDomain).trim();
const redirectEnv = (process.env.DEPLOY_ENABLE_CDN_REDIRECT || "").trim();
const redirectRequested = configuredCdnHost || !redirectEnv ? edgeoneConfig.redirectStatic : redirectEnv === "true";
const enableCdnRedirect = redirectRequested && Boolean(cdnDomain);
if (redirectRequested && !cdnDomain) {
  console.warn("⚠️ 未配置 site.cdnUrl 或 DEPLOY_CDN_DOMAIN，已跳过 CDN 重定向");
}
// CDN 要缓存页面 HTML 时必须透传源站的 Cache-Control；否则这里强制 no-cache 会把边缘缓存废掉
const enableCdnPageCache = edgeoneConfig.cachePages;

// ============================================================
// 恢复真实客户端 IP（provider 无关，适配任意 CDN/云接入/负载均衡）
// ============================================================
// 当源站前还有一层接入层时，nginx 的 $remote_addr 是「回源节点 IP」而非访客 IP，
// 会导致评论入库 IP / 足迹去重 / 限流键全部塌缩成接入层节点 IP。
// 这里用 real_ip 模块从上游转发头里恢复真实客户端：
//   - DEPLOY_TRUSTED_PROXY：前端接入层的「回源 IP 段」，逗号分隔（支持单个 IP 或 CIDR）。
//       填信任谁，必然要知道谁——任意家的接入层填各自回源段即可；若源站防火墙只对
//       接入层开放（外部无法直连源站），可填 0.0.0.0/0（信任所有转发头，安全前提是直连被阻断）。
//   - DEPLOY_REAL_IP_HEADER：上游把真实客户端写在哪个头（默认 X-Forwarded-For，几乎全行业通用；
//       Cloudflare 用 CF-Connecting-IP 等可覆盖）。
const trustedProxy = (process.env.DEPLOY_TRUSTED_PROXY || "").trim();
const realIpHeader = (process.env.DEPLOY_REAL_IP_HEADER || "X-Forwarded-For").trim();
// 逐项清洗：去掉尾部多余的分号/逗号与空白（写成 "0.0.0.0/0;" 会生成 set_real_ip_from 0.0.0.0/0;; → nginx 报错）
const trustedProxyList = trustedProxy
  .split(",")
  .map(entry => entry.trim().replace(/[;,\s]+$/, ""))
  .filter(Boolean);

// 递归模式：on = 取 XFF 里最后一个「非受信」地址（多跳链适用）；
// off = 取 XFF 最后一个地址（即最近一跳代理追加的那个）。
// 信任 0.0.0.0/0（全受信）时 on 会找不到非受信地址 → nginx 保留对端地址（CDN 节点 IP），
// 所有访客 IP 塌缩成同一个 → 评论 IP 全一样、限流键合并成一个。故全受信时默认 off。
const trustsEverything = trustedProxyList.some(ip => ip === "0.0.0.0/0" || ip === "::/0");
const realIpRecursiveSetting = (process.env.DEPLOY_REAL_IP_RECURSIVE || "").trim().toLowerCase();
const realIpRecursive =
  realIpRecursiveSetting === "on" || realIpRecursiveSetting === "off" ? realIpRecursiveSetting : trustsEverything ? "off" : "on";

// ============================================================
// 回源校验（EdgeOne 免费版没有「源站防护」，用回源密钥头替代）
// ============================================================
// EdgeOne 规则引擎「修改 HTTP 回源请求头」以「设置」方式注入密钥头，这里拦下没有/不匹配的直连请求；
// Nitro 的 server/middleware/origin-verify.ts 用同一份 site.config 的 edgeone.originVerify 做最终防线（覆盖 docker 直接映射端口）。
// 逐把 `if (=) { set }` 精确比较而非正则：正则要把头值与 $uri 拼在一个变量里比较，前缀碰撞会被绕过。
const originVerifyConfig = edgeoneConfig.originVerify;
const originVerifyHeader = originVerifyConfig.header.trim().toLowerCase();
const originVerifySecrets = originVerifyConfig.enabled
  ? (process.env.ORIGIN_VERIFY_SECRETS || "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean)
  : [];
const originVerifyBypassPaths = originVerifyConfig.bypassPaths.map(s => s.trim()).filter(Boolean);
const originVerifyMode = resolveOriginVerifyMode(originVerifyConfig.mode, process.env.ORIGIN_VERIFY_MODE);
// 生成的值直接落在 nginx 字符串字面量里：含 " ; $ 等字符会产出非法配置（或被注入指令），只放行 URL-safe 字符
const NGINX_LITERAL = /^[A-Za-z0-9_\-.~:/+=]+$/;
if (originVerifySecrets.length && !/^[a-z0-9-]+$/.test(originVerifyHeader)) {
  console.error(`❌ 错误: site.config.ts edgeone.originVerify.header 只能含小写字母、数字与连字符，当前为 "${originVerifyHeader}"`);
  process.exit(1);
}
if (originVerifySecrets.some(s => !NGINX_LITERAL.test(s)) || originVerifyBypassPaths.some(s => !NGINX_LITERAL.test(s))) {
  console.error("❌ 错误: ORIGIN_VERIFY_SECRETS / site.config.ts edgeone.originVerify.bypassPaths 只能含字母、数字与 _-.~:/+= 字符");
  process.exit(1);
}
const originVerifyVar = `$http_${originVerifyHeader.replace(/-/g, "_")}`;
const originVerifyBlock = !originVerifySecrets.length
  ? ""
  : originVerifyMode === "log"
    ? "# 回源校验：log 模式，nginx 不拦截（仅 Nitro 记录日志）\n"
    : `# 回源校验：没有/不匹配回源密钥头的请求直接 403（${originVerifySecrets.length} 把密钥${originVerifyBypassPaths.length ? `，旁路 ${originVerifyBypassPaths.join(", ")}` : ""}）
set $origin_verify_ok 0;
${originVerifySecrets.map(s => `if (${originVerifyVar} = "${s}") { set $origin_verify_ok 1; }`).join("\n")}
${originVerifyBypassPaths.map(path => `if ($uri = "${path}") { set $origin_verify_ok 1; }`).join("\n")}
if ($origin_verify_ok = 0) { return 403; }

`;

console.log("📝 生成 Nginx 配置...");
console.log(`  站点域名: ${siteDomain}`);
console.log(`  CDN 域名: ${cdnDomain}`);
console.log(`  Node 端口: ${portProd}`);
console.log(`  项目根目录: ${serverRoot}`);
console.log(`  CDN 重定向: ${enableCdnRedirect ? "启用" : "禁用"}`);
console.log(`  CDN 页面缓存: ${enableCdnPageCache ? "启用（透传源站 Cache-Control）" : "禁用（源站强制 no-cache）"}`);
console.log(
  `  真实IP恢复: ${trustedProxyList.length ? `启用（头=${realIpHeader}，回源段=${trustedProxyList.join(",")}，递归=${realIpRecursive}）` : "未启用（DEPLOY_TRUSTED_PROXY 为空）"}`,
);
console.log(
  `  回源校验: ${
    !originVerifyConfig.enabled
      ? "未启用（site.config edgeone.originVerify.enabled=false）"
      : originVerifySecrets.length
        ? `启用（头=${originVerifyHeader}，${originVerifySecrets.length} 把密钥，模式=${originVerifyMode}）`
        : "未启用（ORIGIN_VERIFY_SECRETS 为空）"
  }\n`,
);

// 恢复真实客户端 IP 的指令块（仅在配置了回源段时输出；valid 于 server context）
const realIpBlock = trustedProxyList.length
  ? `# 恢复真实客户端 IP（源站前有 CDN/云接入/负载均衡时启用）
${trustedProxyList.map(ip => `set_real_ip_from ${ip};`).join("\n")}
real_ip_header ${realIpHeader};
real_ip_recursive ${realIpRecursive};

`
  : `# DEPLOY_TRUSTED_PROXY 为空：未恢复真实客户端 IP

`;

// Nginx 配置片段（适用于宝塔面板，已在面板配置好 server 块，只需添加以下内容）
// 页面缓存交给 CDN 边缘时，nginx 不能再强制 no-cache、也不能隐藏源站的 Cache-Control
const serverCacheControl = enableCdnPageCache ? "" : 'add_header Cache-Control "no-cache, no-store, must-revalidate";';

const locationCacheControl = enableCdnPageCache
  ? ""
  : '    proxy_hide_header Cache-Control;\n    add_header Cache-Control "no-cache, no-store, must-revalidate" always;';

const nginxConf = `# 关闭 Nginx 缓存
proxy_no_cache 1;
proxy_cache_bypass 1;
${serverCacheControl}

${realIpBlock}${originVerifyBlock}# Service Worker（必须从主域名提供，不允许 CDN 跨域）
location = /sw.js {
    root ${serverRoot};
    add_header Cache-Control "no-cache" always;
    add_header Service-Worker-Allowed "/" always;
}

# robots.txt（必须从主域名提供，不允许 CDN）
location = /robots.txt {
    root ${serverRoot};
    add_header Cache-Control "public, max-age=3600" always;
}

# RSS 订阅
location = /feed {
    proxy_pass http://127.0.0.1:${portProd};
    proxy_set_header Host $host:$server_port;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header REMOTE-HOST $remote_addr;
    proxy_set_header X-Host $host:$server_port;
    proxy_set_header X-Scheme $scheme;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    # 关键：绕过 nginx 自身缓存
    proxy_no_cache 1;
    proxy_cache_bypass 1;
${enableCdnPageCache ? "" : '    add_header Cache-Control "no-cache, no-store, must-revalidate" always;'}
}

# CDN 重定向规则（静态资源）
${
  enableCdnRedirect
    ? `
# 单文件重定向
location = /favicon.ico {
    return 301 https://${cdnDomain}/favicon.ico;
}
location = /manifest.webmanifest {
    return 301 https://${cdnDomain}/manifest.webmanifest;
}

# 静态资源目录重定向
location ~ ^/(${CDN_ROOT_STATIC_DIRS.join("|")})/ {
    return 301 https://${cdnDomain}$request_uri;
}

# 上传文件重定向
location ~ ^/(uploads)/ {
    return 301 https://${cdnDomain}$request_uri;
}
`
    : `
# CDN 重定向已禁用（未配置 CDN 域名，或 site.config.ts edgeone.redirectStatic=false）
# 配置 site.cdnUrl（或 .env 设置 DEPLOY_CDN_DOMAIN）后可启用 CDN 重定向
`
}

# ============================================
# 实时状态 WebSocket（站主状态 + 在线访客共用）
# 必须单独一段并显式透传 Upgrade，否则会被下面的 location / 降级成普通 HTTP
# ============================================
location = /api/realtime {
    proxy_pass http://127.0.0.1:${portProd};
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    # 连接由客户端 25s 心跳保活；超时给足余量，避免空闲时被 nginx 掐断
    proxy_read_timeout 120s;
    proxy_send_timeout 120s;
    proxy_buffering off;
    proxy_no_cache 1;
    proxy_cache_bypass 1;
}

# ============================================
# 反向代理到 Node.js 服务，若在宝塔面板的伪静态中则本段不用复制
# ============================================

location / {
    proxy_pass http://127.0.0.1:${portProd};
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_http_version 1.1;
    proxy_set_header Connection '';
    proxy_buffering on;
    proxy_buffer_size 64k;
    proxy_buffers 32 64k;
    proxy_busy_buffers_size 128k;
    proxy_no_cache 1;
    proxy_cache_bypass 1;
    proxy_cache off;
${locationCacheControl}
}
`;

// 生成输出文件
const outputPath = path.join(ROOT_DIR, "nginx.conf");
fs.writeFileSync(outputPath, nginxConf, "utf-8");

console.log(`✅ Nginx 配置片段已生成: ${outputPath}`);
