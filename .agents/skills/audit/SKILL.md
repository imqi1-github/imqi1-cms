---
name: audit
description: >-
  对项目某目录做代码/功能体检：列文件与读项目记忆 → 核对 6 条硬性约定 → 找逻辑/运行时 bug →
  给选项让用户决定修复范围 → 修复后按改动类型跑 bun run check、相关测试，并用真实浏览器或 Playwright 复测。
  适用于 admin / API / 组件改动后的整体体检。
---

# /audit — 目录代码/功能体检（约定 + bug + 实测）

按「逐目录人工 review」完成一条龙：列文件 → 核对硬性约定与记忆 → 读逻辑找真 bug → 给选择题由用户定范围 → 修复 → 静态校验 + 按改动类型实测。**不要只扫约定**，也不要在未确认范围前自动修改。

## 0. 确定目标与工作目录
- 参数是一个目录/路径（如 `app/pages/admin`、`server/api/admin`）→ 只审它；无参数 → 先看 `git status --short` 与最近几个提交，优先审当前改动和最近提交触及的文件；范围过大时按目录分段确认。
- 先读 `.agents/memory/MEMORY.md` 和对应域文件 `.agents/memory/domains/<域>.md`，再读目标目录。
- 所有根命令都在 Nuxt 仓库根执行（`pwd` / `git rev-parse --show-toplevel` 确认）；不要因 CWD 残留在 `mini/` 而跑错项目。`mini/` 是仓内独立前端工程（自有 bunfig/tsconfig），只审它时用 `bun run mini:*` 根脚本，或在 `mini/` 内执行其自有脚本。

## 1. 列目录，建立全貌
```bash
rg --files <目录> | sort
```
用 `rg`，避免依赖平台相关的 `find` / `grep` / shell 循环。先按路由、组件、API、`utils`、`types`、测试归类，确认入口、数据流、写操作和调用链。

## 2. 查硬性约定（AGENTS.md 六条 + 项目记忆）
约定来源：`AGENTS.md`「硬性约定」+ `.agents/memory/`。逐条核对：

1. **公开接口白名单**：前台与公开 API 中，`findMany` 必须带 `select` 或逐字段构造响应；禁止 `...row`，也不得带出内部审核字段。
2. **Admin 写接口必带 CSRF**：`/api/admin/*` 的 `POST` / `PUT` / `PATCH` / `DELETE` 全部覆盖。可用 `defineAdminEventHandler`（`server/utils/admin-handler.ts`，登录 + CSRF），或显式调用 `validateCsrfToken`；该 helper 对写方法从 `body.csrfToken` 或 `x-csrf-token` header 取 token，具体以 `server/utils/csrf.ts` / `admin-handler.ts` 为准。前端写请求也要带上对应 token。
3. **DB 规则**：禁止 `migrate dev/reset`；schema/DDL 单一来源是 `scripts/init-db.sql`，必要的一次性变更走幂等 `scripts/` 脚本，且由站主手动执行。库名以 `.env` 的 `DB_NAME` 为准（本机开发 `imqi1`、测试 `imqi1_test`）；`imqi1-cms` / `imqi1-old` / 旧名 `imqi1-nodejs` 是历史快照，不碰。
4. **类型独立文件**：领域/API 类型放 `app/types/apis` 或 `server/types/apis`；API 入参用 zod 局部 `z.infer`，端到端类型用 Nuxt 内置 `InternalApi`。组件局部 Props、纯组件辅助类型不要机械当违规刷屏。
5. **敏感配置运行时化**：不要把 key / token 写死在前端或后端分支。Redis/AMap 走 env + `site.config.ts` / 运行时接口（如 `shared/redis-config.ts`、`app/utils/amap-loader.ts`）；COS 凭据读后台 `informations` 表，`.env` 的 `COS_*` 只供部署脚本使用。
6. **注释与记忆不写历史沿革**：代码注释和 `.agents/memory/` 只写当前成立的结论/约束，不写日期落款、「迁自旧版」「按用户要求调整」「上次智能体改过」；必要注释只留非显而易见的「为什么」，且每条最多一行。

项目记忆里与目录相关的硬约束：
- 删除等破坏性操作走 `useConfirm()`，禁止原生 `confirm()` / `alert()`；`confirm({ ... })` 是自定义确认弹窗，不算违规。
- Admin 写接口 `catch` 别吞 400/404；透传 `statusCode`，Prisma `P2025` 映射为 404。
- 公开动态路由找不到记录时要 `setResponseStatus(404)`。
- 输入长度上限与数据库列长对齐（zod / 表单 / handler 都检查），避免截断或数据库报错。

常用跨平台扫描（`<目录>` 换成待审路径；命中只是线索，逐文件判定）：
```bash
rg --files <目录> | sort
rg -n '^\s*(?:export\s+)?(?:interface|type)\s+[A-Za-z_]' <目录> -g '*.ts' -g '*.vue'
rg -n 'confirm\(\s*[\x22\x27]|window\.(confirm|alert)' <目录>
rg -n 'console\.log' <目录>

# admin 写 handler：无输出通常表示都有守卫（rg 退出码 1 只表示无匹配）
rg --files-without-match 'defineAdminEventHandler|validateCsrfToken' server/api/admin -g '*.post.ts' -g '*.put.ts' -g '*.patch.ts' -g '*.delete.ts'

# admin 前端写请求：结合 csrfToken / x-csrf-token 检查
rg -n 'method:\s*[\x22\x27](POST|PUT|PATCH|DELETE)' app -g '*.ts' -g '*.vue'
```

## 3. 找代码/功能 bug（重点，读文件）
逐个阅读目标文件，重点看：
- **竞态**：重复请求没有「最后写入守卫」（如 `fetchSeq` / AbortController）；搜索防抖缺失；慢响应覆盖新数据；并行切换筛选条件串数据。
- **重复提交**：按钮没有 `submitting` 守卫或禁用态；双击创建/删除产生重复数据。
- **分页边界**：`page` 负数/NaN/0 未钳制；`Math.ceil(total / pageSize)` 计算错误；删除最后一条后 page 越界未回退。
- **空值与 falsy**：可选链缺失；`0` / `false` / `""` 被 `||` 吞掉；`null` 与 `undefined` 混用；空数组/未加载状态处理错误。
- **关联与过滤**：分类/标签操作漏 `metas.type: "category"` / `"tag"` 过滤；跨类型误改误删；content 删除后评论等关联数据成为孤儿；事务边界不一致。
- **输入校验**：zod / handler / DB 列长不一致；数值范围、枚举状态、路径 ID 未校验；必填项只在按钮端校验。
- **状态与交互**：破坏性操作空态/二次确认缺失；未保存离开提醒；草稿预览应为 404；loading、空态、错误态和刷新后状态恢复。
- **接口与错误**：Admin `catch` 吞掉 400/404、未透传 statusCode、`P2025` 未转 404；公开动态路由缺失未 404；响应形状与前端类型/默认分页不一致。
- **一致性与泄露**：同一字段在 ref 与 `document.cookie` 两处取值不一致；同类页面逻辑漂移；响应或日志泄露敏感字段。

只把你确认有触发条件、影响和位置的问题列为 bug；不确定项标为「待验证」，不要当确定违规报。

## 4. 给选项 → 问用户修哪些
- 分开列「硬性约定违规」与「功能 bug / 优化点」，每条给 `file:line` + 触发条件 + 影响 + 建议改法。
- **不要自动修**。用选择题/多选清单问用户：只修硬违规 / 指定编号 / 全修 / 先不修。
- 用户确认范围后再动；修复涉及跨文件时先列写入范围，遵守项目记忆中的约定。改完逐条说明功能影响和是否有回归。

## 5. 修复后验证

### 5.1 静态校验与测试
先回到项目根：
- Nuxt / admin / 组件改动：跑 `bun run check`（`fmt:check` + `lint` + `typecheck` + `tailwindcss:lint`）。快速定位可先跑 `bunx eslint <改动路径>`，但最终仍以 `bun run check` 为准；`nuxi typecheck` 慢属正常，不能降级或跳过。
- 只改 `mini/`：`bun run mini:lint` + `bun run mini:type-check`。
- 相关单测/集成测：`bun run test <pattern>`（内部已隔离并串行，不收集 `test/e2e`）。
- Playwright E2E：`bun run test:e2e`，默认 `E2E_PORT=3001`，会复用已有 dev / 无服务时自启，`workers=1`。首次先装 `test/package.json` 依赖与浏览器（`bun run test:e2e:install`、`bun run --cwd test e2e:browsers`）。
- `bun run test:e2e:smoke` 会访问真实第三方并登录 admin，可能踢掉现有后台会话；不要在并行审计或共享会话审计中顺手跑。
- 改代码必须如实贴报错；若全量校验被另一会话的未提交改动阻塞，指出具体文件，别把自己的错误也算外部问题。只改文档时至少跑 `git diff --check`，无需强跑代码检查。

### 5.2 会话策略（浏览器实测前）
后台是**单端登录**（`server/lib/auth.ts`）：每次登录 admin 都会清掉该用户其它 session。多子智能体/并行审计禁止各自登录，否则互相踢下线。

- **确定实际 dev 服务**：常见是 `http://localhost:3001`（可能绑定 `[::1]`，`127.0.0.1` 未必通），但用户也可能自起 3000 或其它端口。先复用已运行服务；**绝不 kill 或占用用户已跑的端口**。没服务时自己在空闲端口起并记录实际 URL；端口可按 `PORT` / `E2E_PORT` 或服务启动输出确定，不硬编码。
- **并行 / 多子智能体审计（推荐）**：只播种一次共享会话，所有并行会话只读缓存 cookie，不重复登录：
  ```bash
  # Bash；PowerShell 先设 $env:PORT=<实际端口>
  PORT=3001 bash scripts/audit-shared-session.sh
  ```
  脚本把 SID 写入 `.audit-session`（gitignored）；各会话读取该值注入 `session` cookie（HttpOnly）到同一 `http://localhost:<端口>`。并行会话各自用独立 Playwright browser/context/profile；不要让多个会话共用同一个 Chrome profile。
- **API 快速巡检（不启浏览器）**：`PORT=3001 bash scripts/audit-api-check.sh /api/admin/...`（脚本内置一批只读 GET；写接口另取 CSRF token 按方法发送）。
- **Chrome DevTools MCP**：不便于设置 HttpOnly cookie，只用于单会话交互排查；并行审计优先 Playwright 脚本/独立 context 或 API 巡检。
- `--renew` 会让其它会话的旧 SID 失效，只有在确认没有其它审计会话时才用。单会话 fallback 才直接登录种子账号；一旦登录就会踢掉其它会话。
- `.audit-session`、`.audit-cookies*`、`.playwright*` 已 gitignore，测试产物不要提交。

### 5.3 按改动类型实测
- `server/utils`、`server/types`、纯 shared 等非 UI / 非 handler 改动：静态校验 + 相关单测即可，不强制真浏览器。
- 页面、admin 组件、交互流程：真浏览器走一遍进入会话 → 目标页加载/空态 → 搜索/筛选/分页 → 编辑/保存 → 删除确认（先测取消，再用可清理测试数据）→ 检查 console/page error 与网络 4xx/5xx。
- Admin API/写流程：除 API 巡检外，至少用真实浏览器走一次登录态 + CSRF + 前端提交链路；不要只靠 curl 就宣称交互通过。
- 纯公开只读 API：可用 `curl` / 请求脚本 / E2E 验证状态码与响应形状，并检查公开字段白名单。
- 没实际跑过的验证不要汇报为「已实测」；结束后清理自己创建的测试数据，保留用户原 dev 服务。

## 6. 并行与子智能体
若当前 harness 支持多子智能体：阅读/找 bug 阶段按互不重叠目录拆分；发现的问题可由另一个子智能体只读复核；修复阶段按互不重叠文件拆分，最后由主智能体聚合、重新跑 `bun run check` 与实测。共享文件不要并发写。并行浏览器实测必须使用共享会话 + 独立 browser/context，或改用 API 巡检；禁止并行登录、并行 `--renew`、并行 `test:e2e:smoke`。

## 说明
- 与既有 skill 分工：`/review` 只扫约定且只报告；`/check` 只做静态校验；本 skill 是**约定 + 真 bug + 用户拍板 + 回归验证**一条龙。
- 本 skill 的任何扫描命中都只是线索；结论以源码上下文和可复现行为为准。
