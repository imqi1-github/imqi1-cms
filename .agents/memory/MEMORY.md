# Memory Index

每会话自动加载。**只放「跨任务都可能踩」的常驻约定 + 域索引**；具体踩坑按域合并在 `domains/*.md`，动某域前先读对应域文件（顶部有「本域索引」，读前十几行即可定位到具体那一节）。

## 常驻约定（改任何东西都可能踩）

- [每次改动跑 lint 三件套](post-change-lint-chain.md) — 改完即跑 `bun run check`（lint + typecheck + tailwindcss:lint），不攒到提交前
- [代码注释应简短必要](code-comments-should-be-concise.md) — 只写「为什么」，每条最多一行；不写历史沿革/日期落款/迁移叙述
- [import 一律走别名](import-alias-no-relative-paths.md) — 用 `#shared`/`#server`/`#test`/`~`，禁相对路径（两处例外见正文）
- [ESLint 严格模式已落地](eslint-adopted-strict.md) — error 驱动，别降级成 warn
- [公开接口显式白名单字段](public-api-explicit-field-whitelist.md) — findMany 必带 select 或逐字段构造，禁 `...row`（AGENTS.md 硬性约定 1）
- [Admin 写接口必须 CSRF](admin-write-api-csrf-required.md) — POST/PUT 取 body、DELETE 取 header（硬性约定 2）
- [Admin 写接口 catch 别全吞 500](admin-write-catch-swallow-pattern.md) — 带 statusCode 的错误原样抛 + P2025 → 404
- [DB 迁移历史与本地脱节](db-migration-disconnected.md) — 禁 migrate dev/reset，结构变更由站主手动 ALTER（硬性约定 3）
- [重复常量统一进 shared/constants.ts](shared-constants-single-source.md) — 同一值出现 ≥2 处就进 shared（需显式 import）
- [site.config.ts 的值只写事实](site-config-values-stay-bare.md) — 静态资源写裸路径，CDN 前缀归消费点
- [validation 长度上限须对齐列长](validation-length-caps.md) — 上限 ≤ 真实列长，否则「过校验 → 写库溢出 → 500」
- [站点单人运营不变式](single-user-site-invariant.md) — 「任意已登录用户」= 站主本人，别当多用户漏洞
- [dev server 常驻 3000，有则复用、无则自启](agent-dev-port.md) — Nuxt 不支持端口不同的多实例，Agent/E2E/用户共用 3000；绝不 kill 已跑服务；自启的收尾确认 node 子进程真的退出
- [久未触碰文件非必然 bug](stale-config-files-not-always-bug.md) — 先跑 lint / 查 alias 兜底 / 实际 fs 检查，无证据的改动只增技术债

## 域索引（动这些地方前先读）

| 何时读 | 文件 |
|---|---|
| 改 `test/`、`bunfig`、`preload`、mock、类型替身 | [domains/testing.md](domains/testing.md) |
| 改 `test/e2e/`、Playwright 配置、冒烟用例 | [domains/e2e.md](domains/e2e.md) |
| 改 `app/` 页面/组件/composable、`nuxt.config.ts`、全局样式 | [domains/nuxt.md](domains/nuxt.md) |
| 改 Tiptap、MarkdownEditor、markdown 渲染、admin 表单/弹窗 | [domains/editor.md](domains/editor.md) |
| 改 LivePhoto、页脚音乐、aplayer、灯箱、CSP | [domains/media.md](domains/media.md) |
| 改 `mini/`、mini 端 API、评论渲染 | [domains/mini.md](domains/mini.md) |
| 改 TravelMap、AMap 初始化、marker/点聚合 | [domains/map.md](domains/map.md) |
| 改 auth、session、SSRF、代理、admin 写接口、COS 签名 | [domains/security.md](domains/security.md) |
| 改 routeRules 缓存、source-cache、Redis、EdgeOne 失效、`/api/realtime` | [domains/cache.md](domains/cache.md) |
| 改构建/上传脚本、docker、宝塔、发版、`/audit`、`/link-audit`、文档站 | [domains/ops.md](domains/ops.md) |
| 改 `prisma/schema.prisma`、`scripts/init-db.sql`、DB 相关测试 | [domains/db.md](domains/db.md) |
| 改 `desktop/`、`/api/agent/*`、站主状态 | [domains/desktop.md](domains/desktop.md) |

## 维护约定

- **编辑记忆直接改仓库 `.agents/memory/` 下的文件**，不要用 harness 自带的记忆写入机制——它写用户级路径，换 harness / 换机器读不到，还会带 `node_type` / `originSessionId` / `modified` 这类字段。
- 新记忆先判断属于哪个域 → 追加进 `domains/<域>.md`：顶部「本域索引」加一行 hook，正文加一节 `## <标题>`。
- 只有「跨任务都可能踩」的才进上面的常驻约定，并保持单文件（其它域文件用 `[[slug]]` 引用它）。
- 域索引行只写触发条件与结论，细节留在正文；别把正文搬进索引。
- 已下线 / 已被 lint 或类型强制的记忆直接删（git 可回溯），不另开 archive 堆积。
- **一次性问题不入记忆** — 很多 bug / 怪现象其实是「以前改的代码或老依赖在新环境下才暴露」的一次性问题，不是多个文件里反复出现、需要反复复用的知识。这类排查结论修完就完，**别写进 `.agents/memory/`**（域文件、常驻区都不加）。只有「改动前不看就会再犯、且会反复踩」的才值得记。
