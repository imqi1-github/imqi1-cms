// 评论归属地运营商 → 图标 + 显示名映射（tooltip 用）
// 数据来自 qqwry 的 isp 字段：国内多为「电信/联通/移动/广电」，境外为英文运营商名。
import type { CarrierInfo } from "~/types/utils/carrier";

interface CarrierRule {
  pattern: RegExp;
  name: string;
  icon: string;
}

const CARRIER_RULES: CarrierRule[] = [
  { pattern: /广电|Broadnet|CBN/i, name: "中国广电", icon: "app:carrier-broadnet" },
  { pattern: /联通|Unicom|网通/iu, name: "中国联通", icon: "app:carrier-unicom" },
  { pattern: /电信|Telecom|Chinanet/iu, name: "中国电信", icon: "app:carrier-telecom" },
  { pattern: /移动|Mobile|CMNET|铁通/iu, name: "中国移动", icon: "app:carrier-mobile" },
  { pattern: /Vodafone|沃达丰/i, name: "Vodafone", icon: "app:carrier-vodafone" },
  { pattern: /Verizon/i, name: "Verizon", icon: "app:carrier-verizon" },
  { pattern: /AT&T|AT\s*&\s*T/i, name: "AT&T", icon: "app:carrier-att" },
  { pattern: /T-?Mobile|T\s*Mobile/i, name: "T-Mobile", icon: "app:carrier-tmobile" },
  { pattern: /Deutsche\s*Telekom|Telekom/i, name: "Deutsche Telekom", icon: "app:carrier-telekom" },
  { pattern: /Movistar/i, name: "Movistar", icon: "app:carrier-movistar" },
  { pattern: /Telefonica|Telefónica/i, name: "Telefónica", icon: "app:carrier-telefonica" },
  { pattern: /Orange/i, name: "Orange", icon: "app:carrier-orange" },
  { pattern: /SoftBank|软银/i, name: "SoftBank 软银", icon: "app:carrier-softbank" },
  { pattern: /NTT|Docomo|DOCOMO/i, name: "NTT Docomo", icon: "app:carrier-docomo" },
  { pattern: /Virgin\s*Media/i, name: "Virgin Media", icon: "app:carrier-virginmedia" },
  { pattern: /\bBT\b|British\s*Telecom/i, name: "BT", icon: "app:carrier-bt" },
  { pattern: /\bSky\b/i, name: "Sky", icon: "app:carrier-sky" },
  { pattern: /\bO2\b|O₂/i, name: "O2", icon: "app:carrier-o2" },
];

const FALLBACK_ICON = "ri:signal-tower-line";

/** 归属地运营商字符串 → carrier 展示信息；空串返回 null（不显示图标） */
export function resolveCarrier(isp: string | null | undefined): CarrierInfo | null {
  const raw = (isp || "").trim();
  if (!raw) return null;
  const hit = CARRIER_RULES.find(rule => rule.pattern.test(raw));
  if (hit) return { name: hit.name, icon: hit.icon };
  return { name: raw, icon: FALLBACK_ICON };
}
