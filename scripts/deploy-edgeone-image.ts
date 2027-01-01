#!/usr/bin/env node
/**
 * 部署 EdgeOne 图片处理边缘函数与触发规则。
 *
 * 用法：bun scripts/deploy-edgeone-image.ts
 * 环境变量：EDGEONE_ZONE_ID、EDGEONE_SECRET_ID、EDGEONE_SECRET_KEY（缺省回退 COS_* 与按站点域名查 zone）
 *
 * 函数源码在 scripts/edgeone/image-optimize.js；规则只匹配 cdn 主机且带 eo-image 查询参数的请求。
 * 页面只会对 site.config.ts `edgeone.imageOptimize.cdnHosts` 中登记的主机生成处理参数。
 * 已存在同名函数/规则时先删后建。
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";

import { signTencentCloudRequest } from "../server/utils/cdn/tencent-signature";
import { siteConfig } from "../site.config";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, "..", ".env"), quiet: true });

const FUNCTION_NAME = "image-optimize";
const RULE_REMARK = "cdn-image-optimize";
const FUNCTION_REMARK = "按 URL 参数缩放并转 WebP（eo-image=1&w=&q=）";
const SERVICE = "teo";
const VERSION = "2022-09-01";
const host = siteConfig.edgeone.purge.apiHost || "teo.tencentcloudapi.com";
const secretId = process.env.EDGEONE_SECRET_ID || process.env.COS_SECRET_ID || "";
const secretKey = process.env.EDGEONE_SECRET_KEY || process.env.COS_SECRET_KEY || "";

if (!secretId || !secretKey) {
  console.error("缺少腾讯云 API 密钥（EDGEONE_SECRET_ID/KEY 或 COS_SECRET_ID/KEY）");
  process.exit(1);
}

const credential = { secretId, secretKey };

interface TeoResponse {
  Response?: Record<string, unknown> & { Error?: { Code?: string; Message?: string }; RequestId?: string };
}

async function call(action: string, payload: Record<string, unknown>): Promise<TeoResponse["Response"]> {
  const signed = signTencentCloudRequest({
    service: SERVICE,
    version: VERSION,
    action,
    host,
    payload,
    credential,
  });
  const res = await fetch(signed.url, {
    method: "POST",
    headers: signed.headers,
    body: signed.body,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`EdgeOne ${action} HTTP ${res.status}: ${text.slice(0, 300)}`);
  let parsed: TeoResponse;
  try {
    parsed = JSON.parse(text) as TeoResponse;
  } catch {
    throw new Error(`EdgeOne ${action} 返回非 JSON: ${text.slice(0, 300)}`);
  }
  if (!parsed.Response) throw new Error(`EdgeOne ${action} 响应缺少 Response`);
  return parsed.Response;
}

async function callChecked(action: string, payload: Record<string, unknown>) {
  const response = await call(action, payload);
  const error = response?.Error;
  if (error) throw new Error(`EdgeOne ${action} 失败: ${error.Code ?? "UnknownError"}: ${error.Message ?? ""}`);
  return response ?? {};
}

async function resolveZoneId(): Promise<string> {
  if (process.env.EDGEONE_ZONE_ID) return process.env.EDGEONE_ZONE_ID;
  const response = await callChecked("DescribeZones", {});
  const zones = (response.Zones as Array<{ ZoneId?: string; ZoneName?: string; Status?: string }> | undefined) ?? [];
  const rootDomain = siteConfig.site.rootDomain.toLowerCase();
  const matched = zones.find(zone => zone.ZoneName?.toLowerCase() === rootDomain && zone.Status === "active");
  if (!matched?.ZoneId) {
    const names = zones.map(zone => `${zone.ZoneName}(${zone.Status})`).join(", ");
    throw new Error(`未找到站点 ${rootDomain} 的 active zone，请设置 EDGEONE_ZONE_ID（现有：${names}）`);
  }
  return matched.ZoneId;
}

interface FunctionInfo {
  FunctionId?: string;
  Name?: string;
  Status?: string;
}

interface RuleInfo {
  RuleId?: string;
  FunctionId?: string;
  Remark?: string;
}

async function listFunctions(zoneId: string): Promise<FunctionInfo[]> {
  const response = await callChecked("DescribeFunctions", { ZoneId: zoneId, Limit: 200 });
  return (response.Functions as FunctionInfo[] | undefined) ?? [];
}

async function listRules(zoneId: string): Promise<RuleInfo[]> {
  const response = await callChecked("DescribeFunctionRules", { ZoneId: zoneId });
  return (response.FunctionRules as RuleInfo[] | undefined) ?? [];
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const zoneId = await resolveZoneId();
  const cdnHost = new URL(siteConfig.site.cdnUrl).host;
  const content = await readFile(join(__dirname, "edgeone", "image-optimize.js"), "utf8");

  console.log(`zone=${zoneId} host=${cdnHost}`);
  const imageOptimize = siteConfig.edgeone.imageOptimize;
  if (!imageOptimize.enabled) {
    console.warn("提示: site.config.ts edgeone.imageOptimize.enabled=false，页面不会使用优化地址");
  } else if (!imageOptimize.cdnHosts.some(item => item.trim().toLowerCase() === cdnHost.toLowerCase())) {
    console.warn(`提示: ${cdnHost} 不在 edgeone.imageOptimize.cdnHosts 中，页面不会使用优化地址；加入后需重新 build`);
  }

  const existingRules = await listRules(zoneId);
  const existingFunctions = await listFunctions(zoneId);
  const existingFunction = existingFunctions.find(
    fn => fn.Name === FUNCTION_NAME || fn.Name?.startsWith(`${FUNCTION_NAME}-`) || (fn as { Remark?: string }).Remark === FUNCTION_REMARK,
  );

  const staleRuleIds = existingRules
    .filter(rule => {
      if (!rule.RuleId) return false;
      const belongsToFunction = Boolean(existingFunction?.FunctionId && rule.FunctionId === existingFunction.FunctionId);
      return belongsToFunction || rule.Remark === RULE_REMARK;
    })
    .map(rule => rule.RuleId as string);

  if (staleRuleIds.length > 0) {
    await callChecked("DeleteFunctionRules", { ZoneId: zoneId, RuleIds: staleRuleIds });
    console.log(`已删除旧规则 ${staleRuleIds.join(", ")}`);
  }
  if (existingFunction?.FunctionId) {
    await callChecked("DeleteFunction", { ZoneId: zoneId, FunctionId: existingFunction.FunctionId });
    console.log(`已删除旧函数 ${existingFunction.FunctionId}`);
  }

  const created = await callChecked("CreateFunction", {
    ZoneId: zoneId,
    Name: FUNCTION_NAME,
    Content: content,
    Remark: FUNCTION_REMARK,
  });
  const functionId = created.FunctionId as string | undefined;
  if (!functionId) throw new Error(`CreateFunction 未返回 FunctionId: ${JSON.stringify(created).slice(0, 300)}`);
  console.log(`已创建函数 ${functionId}（${FUNCTION_NAME}）`);

  let ruleId: string | undefined;
  let lastError: unknown;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    try {
      const rule = await callChecked("CreateFunctionRule", {
        ZoneId: zoneId,
        FunctionRuleConditions: [
          {
            RuleConditions: [
              { Target: "host", Operator: "equal", Values: [cdnHost], IgnoreCase: true },
              { Target: "query_string", Operator: "exist", Name: "eo-image", Values: [] },
            ],
          },
        ],
        TriggerType: "direct",
        FunctionId: functionId,
        Remark: RULE_REMARK,
      });
      ruleId = rule.RuleId as string | undefined;
      break;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("DuplicateRule") || message.includes("InvalidParameter")) throw error;
      await sleep(5000);
    }
  }
  if (!ruleId) throw new Error(`CreateFunctionRule 创建失败: ${String(lastError)}`);
  console.log(`已创建触发规则 ${ruleId}，配置下发约需 1-2 分钟`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
