#!/usr/bin/env bun
/**
 * 检测已安装依赖中的安全公告（bun audit）。
 *
 * 默认 registry（npmmirror）不提供安全公告接口，必须显式指定官方 registry。
 * 有公告时以退出码 1 结束，便于接进检查流程；网络/接口失败时退出码 2，与「发现漏洞」区分。
 *
 * 用法：
 *   bun run check:security                    全部级别都算失败（默认）
 *   bun run check:security -- --level=high    只把 high 及以上计为失败（输出仍列出全部）
 *   bun run check:security -- --prod          只看运行时依赖（不含 devDependencies）
 */
const AUDIT_REGISTRY = "https://registry.npmjs.org";

type Severity = "critical" | "high" | "moderate" | "low";

interface Advisory {
  id: number;
  url: string;
  title: string;
  severity: Severity;
  vulnerable_versions: string;
}

const SEVERITY_ORDER: Severity[] = ["critical", "high", "moderate", "low"];

const args = process.argv.slice(2);
const levelArg = args.find(arg => arg.startsWith("--level="));
const failLevel: Severity = (() => {
  const value = levelArg?.split("=")[1];
  return SEVERITY_ORDER.includes(value as Severity) ? (value as Severity) : "low";
})();
const prodOnly = args.includes("--prod");

const cmd = ["bun", "audit", "--registry", AUDIT_REGISTRY, "--json"];
// bun audit 的 --production 跳过 devDependencies
if (prodOnly) cmd.push("--production");

const proc = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" });
const stdout = proc.stdout.toString().trim();
const stderr = proc.stderr.toString().trim();

let report: Record<string, Advisory[]>;
try {
  report = JSON.parse(stdout);
  if (!report || typeof report !== "object" || Array.isArray(report)) throw new Error("非对象");
} catch {
  console.error("❌ 安全公告检测失败（无法获取审计结果）：");
  console.error(stderr || stdout || `bun audit 退出码 ${proc.exitCode}`);
  process.exit(2);
}

const packages = Object.entries(report);
if (packages.length === 0) {
  console.log("✅ 未发现安全公告");
  process.exit(0);
}

const counts: Record<Severity, number> = { critical: 0, high: 0, moderate: 0, low: 0 };
for (const [, advisories] of packages) {
  for (const advisory of advisories) counts[advisory.severity] = (counts[advisory.severity] ?? 0) + 1;
}

console.log(`⚠️  发现 ${packages.length} 个包存在安全公告（共 ${Object.values(counts).reduce((a, b) => a + b, 0)} 条）：`);
console.log(`   critical ${counts.critical}  high ${counts.high}  moderate ${counts.moderate}  low ${counts.low}\n`);

const failIndex = SEVERITY_ORDER.indexOf(failLevel);
let hasFatal = false;
for (const [name, advisories] of packages) {
  console.log(`${name}`);
  for (const advisory of [...advisories].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity))) {
    const fatal = SEVERITY_ORDER.indexOf(advisory.severity) <= failIndex;
    if (fatal) hasFatal = true;
    console.log(`  [${advisory.severity}] ${advisory.title}`);
    console.log(`    影响版本 ${advisory.vulnerable_versions}  ${advisory.url}`);
  }
  console.log("");
}

if (hasFatal) {
  console.error(`❌ 存在 ${failLevel} 及以上级别的安全公告；可尝试 bun audit fix（或逐项升级）`);
  process.exit(1);
}
console.log(`ℹ️  没有 ${failLevel} 及以上级别的安全公告（仅列出更低级别供参考）`);
process.exit(0);
