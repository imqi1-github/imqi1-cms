/**
 * CDN 刷新入口
 *
 * 行为配置在 site.config.ts 的 `edgeone.purge`；环境变量只放凭据：
 *   EDGEONE_ZONE_ID                    必填，EdgeOne 站点 ID
 *   EDGEONE_SECRET_ID / EDGEONE_SECRET_KEY  可选，缺省复用 COS_SECRET_ID / COS_SECRET_KEY
 *
 * 新增一家 CDN 只需在这里注册实现。未配置时 createCdnProvider() 返回 null，调用方整段跳过。
 */

import { EdgeOneCdnProvider } from "./edgeone";

import type { CdnProvider, CdnPurgeResult } from "#server/types/utils/cdn";
import { log } from "#server/utils/log";
import { siteConfig } from "~~/site.config";

function envStr(name: string): string {
  return (process.env[name] || "").trim();
}

/**
 * 开发环境恒不启用 CDN 刷新（与「开发恒不启用 Redis」同口径）。
 *
 * 不加这道闸的话，本地 .env 里配了 ZoneId/密钥时，**每次写库都会真调 EdgeOne 刷生产站**——
 * 白烧刷新额度，还可能把线上页面刷成旧内容（本地数据与线上不同）。
 */
export function isCdnDisabledByEnv(): boolean {
  return process.env.NODE_ENV === "development";
}

/** 是否在配置层关闭了 CDN 刷新（edgeone.purge.enabled=false） */
export function isCdnPurgeDisabledByConfig(): boolean {
  return !siteConfig.edgeone.purge.enabled;
}

/**
 * 写库后自动刷新边缘缓存：默认开启，edgeone.purge.autoPurge=false 关闭。
 *
 * 刷新前做了 0.5 秒防抖 + 精确 URL 展开，一次编辑会话只消耗少量 URL 额度；
 * 后台手动刷新与 MCP 的 target=cdn 不受此开关限制（那是明确的人工动作）。
 */
export function isAutoPurgeEnabled(): boolean {
  if (isCdnPurgeDisabledByConfig()) return false;
  return siteConfig.edgeone.purge.autoPurge;
}

/** 启动时是否在构建变化后刷新边缘缓存（edgeone.purge.onStartup=false 关闭） */
export function isCdnPurgeOnStartupEnabled(): boolean {
  if (isCdnPurgeDisabledByConfig()) return false;
  return siteConfig.edgeone.purge.onStartup;
}

/** 站内路由映射刷新目标时使用的站点根地址 */
export function getCdnPurgeBaseUrl(): string {
  return siteConfig.site.url.replace(/\/+$/, "");
}

/**
 * 启动时是否需要刷边缘缓存：构建变了才刷
 *
 * 旧 HTML 引用 `static/<buildHash>` 的静态资源，换构建后资源可能已被清理；
 * 但每次重启都刷会白烧额度（重启一天可能好几次），故用 buildHash 做去重。
 */
export function shouldResetEdgeCache(lastBuildHash: string | null | undefined, buildHash: string): boolean {
  if (!buildHash) return false;
  return lastBuildHash !== buildHash;
}

/** 构造当前配置的 provider；未启用返回 null */
export function createCdnProvider(): CdnProvider | null {
  if (isCdnDisabledByEnv() || isCdnPurgeDisabledByConfig()) return null;

  const zoneId = envStr("EDGEONE_ZONE_ID");
  const secretId = envStr("EDGEONE_SECRET_ID") || envStr("COS_SECRET_ID");
  const secretKey = envStr("EDGEONE_SECRET_KEY") || envStr("COS_SECRET_KEY");
  if (!zoneId || !secretId || !secretKey) return null;

  const purgeConfig = siteConfig.edgeone.purge;
  return new EdgeOneCdnProvider(
    {
      zoneId,
      secretId,
      secretKey,
      region: purgeConfig.region || undefined,
      host: purgeConfig.apiHost || undefined,
      batchSize: purgeConfig.batchSize > 0 ? purgeConfig.batchSize : undefined,
    },
    {
      baseUrl: getCdnPurgeBaseUrl(),
      purgeScope: purgeConfig.scope === "site" ? "site" : "route",
    },
  );
}

/** 是否启用了 CDN 刷新 */
export function isCdnEnabled(): boolean {
  return createCdnProvider()?.isEnabled() ?? false;
}

/**
 * 刷新额度耗尽的熔断状态。
 *
 * CDN 套餐的刷新额度是按天的，用尽后继续提交只会一直报错。此时当天不再尝试刷新，
 * 内容靠边缘缓存 TTL 自然更新（见 site.config build.edgeCacheSeconds）。
 */
let quotaExhaustedDay = "";

/** 今天的日期键（额度按天计，跨天要复位） */
function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/** 额度是否已耗尽（当天不再尝试刷新） */
export function isCdnQuotaExhausted(): boolean {
  if (!quotaExhaustedDay) return false;
  if (quotaExhaustedDay !== todayKey()) {
    quotaExhaustedDay = "";
    return false;
  }
  return true;
}

/** 额度耗尽时记下状态并只警告一次 */
function markQuotaExhausted(error: string): void {
  if (quotaExhaustedDay === todayKey()) return;
  quotaExhaustedDay = todayKey();
  log.error("[cdn] 刷新额度已耗尽，当天不再自动刷新；内容将在边缘缓存 TTL 到期后自动更新", { error });
}

/** 未配置 CDN 时只告警一次：否则忘配密钥会全程静默，内容不即时更新也没人知道 */
let notConfiguredWarned = false;

/** 未配置 CDN 刷新时的告警（自动刷新路径也要调，否则忘配密钥会全程静默） */
export function warnCdnNotConfigured(): void {
  warnNotConfigured();
}

function warnNotConfigured(): void {
  if (notConfiguredWarned || isCdnDisabledByEnv() || isCdnPurgeDisabledByConfig()) return;
  notConfiguredWarned = true;
  log.error("[cdn] 未启用 CDN 刷新：内容变更后不会立即从边缘缓存失效（缺 EDGEONE_ZONE_ID，或腾讯云密钥 COS_SECRET_ID/KEY 未配置）", {});
}

/**
 * 执行刷新并记缓存日志（自动刷新与后台手动刷新共用，日志口径一致）
 *
 * @param provider 已构造好的 provider
 * @param run 具体的刷新动作
 * @param meta 日志附加信息（来源、路由）
 */
export async function runCdnPurge(
  provider: CdnProvider,
  run: () => Promise<CdnPurgeResult>,
  meta: { 来源: string; 路由?: string },
): Promise<CdnPurgeResult> {
  const result = await run();
  if (!result.success && result.error?.includes("LimitExceeded.DailyQuota")) {
    markQuotaExhausted(result.error);
  }
  log.cache("CDN 刷新", {
    provider: provider.name,
    来源: meta.来源,
    路由: meta.路由,
    目标数: result.requested,
    结果: result.success ? "成功" : `失败 ${result.error ?? ""}`,
    // note 里有「额度不足，N 个目标未提交」这类关键信息 —— 不进日志就等于没发生
    备注: result.note,
    任务号: result.taskId,
    状态: result.status,
  });
  return result;
}

/**
 * 按站内路由刷新（写库后调用）
 *
 * 路由用 shared/constants.ts 里那组失效路由常量（Nitro 匹配串，如 `/content/**`）。
 * 未启用 CDN 时返回 null；失败只记日志不抛——刷新失败不该影响写库。
 *
 * @param routes 路由列表；空/缺省 = 全站页面（根目录前缀）
 * @param source 日志来源标记（自动刷新 / 人工触发），用于事后归因额度
 */
export async function purgeCdnRoutes(routes?: string[], source = "自动"): Promise<CdnPurgeResult | null> {
  const provider = createCdnProvider();
  if (!provider?.isEnabled()) {
    warnNotConfigured();
    return null;
  }
  if (isCdnQuotaExhausted()) return null;

  try {
    return await runCdnPurge(provider, () => provider.purgeRoutes(routes ?? []), {
      来源: source,
      路由: routes?.length ? routes.join(",") : "(全站)",
    });
  } catch (error) {
    log.error("[cdn] 刷新失败", { error });
    return null;
  }
}

/** 按精确 URL 列表刷新（默认来源=自动，与 purgeCdnRoutes 同口径；后台/MCP 会显式传来源） */
export async function purgeCdnUrls(urls: string[], source = "自动"): Promise<CdnPurgeResult | null> {
  const provider = createCdnProvider();
  if (!provider?.isEnabled()) {
    warnNotConfigured();
    return null;
  }

  try {
    return await runCdnPurge(provider, () => provider.purgeUrls(urls), { 来源: source });
  } catch (error) {
    log.error("[cdn] 刷新失败", { error });
    return null;
  }
}
