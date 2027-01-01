---
name: domain-ops
description: build-hash 与热修、增量上传、Gitee+GitHub 发版、宝塔白名单、MCP 运维、/audit 与 /link-audit、文档站权威
metadata:
  type: project
---

# 构建 / 上传 / 发版 / 运维 / 流程

> 何时读：改构建与上传脚本、docker、宝塔、发版、/audit、/link-audit、文档站前。

## 本域索引

- **build-hash.json 写入机制与 nitro 路径脆弱性** — 唯一写入者是 postbuild update-sw-cdn.ts；产物路径随版本变必须动态定位，否则 build-hash.json 静默缺失 + sw.js 双斜杠
- **server-only 热修只改单个 chunk** — chunk 导入别名每次 build 都变；build hash 烘焙进 server 端，不能只传 .output/server；node --check 不解析导入，守卫要前置
- **增量上传按 sha256 清单而非文件大小** — Nitro 路由/共享 chunk 文件名稳定，size-only 跳过会留下旧模块 ⇒ 全站 405/500；upload:server --incremental 现在用远端 .upload-manifest.json 的 sha256 比对，缺清单回落全量
- **Gitee 私有源 + GitHub 发版 SOP** — 双仓库角色固定：Gitee=私有源（日常 push 第一落点）、GitHub=公开（一版一 Release）；远程名与 .git/config 结构机器相关，先 `git remote -v` 按 gitee.com / github.com 的 URL 辨认实际名字，别写死 origin；判本人=`git ls-remote` 私有 Gitee 可连
- **宝塔 API 白名单是动态 IP** — restart:server 报 IP校验失败 = 本机公网 IP 变了；改 /www/server/panel/config/api.json 的 limit_addr（IPv4+IPv6），改前备份
- **MCP 运维工具组（MCP_OPS_TOKEN 门禁）** — /mcp 加 5 个运维工具，未配 MCP_OPS_TOKEN 整组不注册；clear_cache 是唯一非 readOnly；get_cache_info 统计真实 Redis 键前缀（rl: 是内部前缀）
- **/link-audit 友链订阅合规审查** — 只走百度内容审核；结论映射为不合规0.90/疑似0.65；处置走 admin API 才失效 ISR 缓存；密钥只放 .env.local
- **/audit Skill 体检流程** — 约定+真 bug+拍板+实测一条龙（/review 只扫约定、/check 只 lint/typecheck）；dev server 绑 [::1]:3000，有则复用、无则自启；绝不 kill 已在跑的 dev
- **依赖升级与 bun audit** — audit 必须走 npmjs registry；根目录升级前先停 dev server（rollup 原生 DLL 锁）；被上游锁死的传递依赖用 package.json overrides（含 parent>child）；markdown-it 15 自带类型
- **教程以文档站为权威** — 教程正文写 X:/imqi1-docs 的 content/**/*.mdx（路由=文件路径）；README 只做速览+链接，不复述步骤；写完核实文件未被并发写入覆盖

## build-hash.json 写入机制与 nitro 路径脆弱性

**.output/build-hash.json 唯一写入者是 postbuild 脚本 `scripts/update-sw-cdn.ts`。** `nuxt.config.ts` 第 13 行注释「由 `build:done` hook 落盘」是**空头支票——全仓库没有 build:done hook**（vite:extendConfig / nitro.hooks.compiled 都不是）。谁若按注释去找 hook 会空手而归。

### 机制
`update-sw-cdn.ts` 从 nitro 服务端产物里正则抓 `"buildHash":"<ts>-<hex>"`，据此写 `{ hash, dir: "static/<hash>" }` 到 `.output/build-hash.json`，供 `upload-cos.mjs` 作 COS 前缀（`${dir}/${相对路径}`，dir 无前导斜杠）。若 `nuxt build` 时 `NODE_ENV!=production`，buildHash 为空串，无需此文件。

### 为何会坏（2026-09-01 实战）
脚本曾**硬编码**产物路径 `.output/server/chunks/_/nitro.mjs`，但 Nitro 版本间该文件位置会变：
- 较早：`chunks/_/nitro.mjs`（`chunks/_` 实为服务端 util chunk，往往没有 nitro.mjs）
- nuxt 4.4.8 / Nitro 2.13.4：`chunks/nitro/nitro.mjs`

路径不中 → `readFileSync` 抛 ENOENT → 被脚本 `catch` 吞掉（仅 stderr 一行）→ `buildHashDir` 保持空串 → `.output/build-hash.json` **静默缺失**。触发点：升级/锁定 nuxt.(提交「锁定 4.4.8 回退 4.5」) 改变 nitro 布局。

**连带症状**：`buildHashDir=""` 时脚本把 sw.js 的 precache 改写为 `url:"https://cdn.xxx.com//xxx.js"`（**双斜杠**，因 `${base}/` + `""` 拼接）。且**脚本对已是 `https://` 绝对 URL 的项 `return` 跳过**（防重复改写），故被污染过的 sw.js **不会自愈**——干净重建 `bun run build` 才重新生成相对 URL→改写正确。

### 修复（已应用）
不再硬编码路径：先试已知候选 `chunks/nitro/nitro.mjs`、`chunks/_/nitro.mjs`，找不到再递归扫描 `.output/server/chunks` 下所有 `.mjs` 找 `"buildHash"`。见 `update-sw-cdn.ts` 的 `findFileWithRegex` + 候选数组 + 兜底。

### 核对一致性
`node -e "...match(/\"buildHash\":\s*\"([^\"]+)\"/)..."` 取 nitro.mjs 的 hash，须等于 `build-hash.json` 的 hash（别用 `grep -oE`——688KB minified 文件被当二进制，`-o` 抓不到；nginx 用 `grep -a` 或 node）。统计字符串用 `grep -oc` 而非 `grep | head && echo`（head 恒 0 致 `&&` 假阳性）。

## server-only 热修只改单个 chunk

**server-only 改动的免打包热修路径**（线上出问题时用，等下次发版被覆盖）：

- Nitro 把每个 api handler 编译成独立 chunk：`.output/server/chunks/routes/api/**`；共享 util 的导出在 `chunks/_/nitro.mjs`，导入方用**别名**（形如 `getClientIp as ab` 导出、`ab as getClientIp` 导入）。**别名每次 build 都会变**，跨版本覆盖前必须核对。
- build hash 烘焙进 server bundle（`runtimeConfig.buildHash`，由 `/api/site` 下发）⇒ **重 build 后只传 `.output/server` 会断静态引用**（`static/<新hash>` 不在 COS）。真·增量只能点传单个 chunk、不动 hash；或运行时 `NUXT_BUILD_HASH=<旧hash>` 压住（备用手段）。
- 实际手段是**在服务器上就地 sed**（比点传更稳）：改前必须有前置 grep 守卫（旧实现还在 + 导出别名一致，如 `grep -c "getClientIp as ab" .output/server/chunks/_/nitro.mjs`）；改完 `node --check` + 留 `.bak-<时间戳>`。
  ⚠️ **`node --check` 只查语法、不解析导入** —— 别名错了该路由**首次请求**才炸（懒加载 500）。
- 产物里中文是 `\uXXXX` 转义、变量名带 `_count2` 之类后缀，定位要靠 grep，不能照抄源码。
- 补丁期间**别再跑 `bun run build`**（会重写 `.output`，丢掉补丁）。

相关：`domains/ops.md` 的「build-hash.json 写入机制与 nitro 路径脆弱性」

## 增量上传按 sha256 清单而非文件大小

**size-only 增量曾把生产搞挂**：Nitro 的 `chunks/routes/**`、`chunks/_/**` 是**稳定文件名**（不带 content hash），只有 `chunks/build/**` 带 hash。按「远端大小一致就跳过」上传后，旧的路由模块与新 `nitro.mjs` 不配套 ⇒ 全站 HTML 路由 405 `HTTP method is not allowed`、`/api/site` 500。补救只能全量重传 + 重启。

**现行 `scripts/upload-server.ts --incremental`**：

- 远端 `<remoteDir>/.upload-manifest.json` 存 `{version:1, files:{相对路径: sha256}}`；只有本地哈希与清单一致才跳过。
- 清单缺失/损坏 → 全量上传；上传失败的文件保留旧哈希（或省略），下次仍会重传。
- 首次改用哈希清单时会全量传一次并写清单，之后 server-only 热修才真正只传变化文件。
- 清单文件放在 server 产物根目录，不在 `public`/静态路由下，不会被访问到。

验证方式：连续跑两次 `--incremental`，第二次应为「跳过 N 个未变文件，待上传 0 个」。

相关：`domains/ops.md` 的「server-only 热修只改单个 chunk」、`domains/ops.md` 的「build-hash.json 写入机制与 nitro 路径脆弱性」

## Gitee 私有源 + GitHub 发版 SOP

本仓库**双远程仓库**、**单人运营**（站主=棋，见 [[single-user-site-invariant]]）。这套发版 SOP **只对站主本人有效**。

**两个仓库的角色固定，远程名不固定**：一个是 **Gitee 私有源** `https://gitee.com/imqi1-gitee/imqi1-cms.git`（无 release/issues，纯源码存储，**源码第一落点**，日常提交最先推它）；另一个是 **GitHub 公开仓** `https://github.com/imqi1-github/imqi1-cms`（完整开源套件，issues/releases，**一版本一 Release**，标题格式 **`vX.Y.Z-主题更新`**，例 `v1.0.2-cache更新`）。

不同机器的 `.git/config` 远程结构不一样：可能是两个 remote 名（一台机器上 `origin` 指 Gitee、`github` 指 GitHub，另一台可能完全不同），也可能是单个 remote 配多个 url/pushurl。**远程叫什么名字不重要，别在记忆、脚本或命令里写死「origin=Gitee、github=GitHub」**。操作前先 `git remote -v`，按 URL 里的 `gitee.com` / `github.com` 辨认；下文 `<gitee>` / `<github>` 都指辨认出的实际 remote 名（也可直接贴完整 URL）。

**AI 执行前先判本人**：`git ls-remote <gitee>`（或直接贴 Gitee URL）能连上 = 本人环境——只有本人有私有 Gitee 的凭据；他人 clone/fork 要么没配这个远程、要么连不上/401。连得上 → 本人，执行本 SOP；连不上 → 非本人（公开 fork），**别跑 owner-only 的写操作/发版**。

**日常提交**：第一时间 `git push <gitee> master`（源码在 Gitee 最先）。裸 `git push` 只推当前分支的上游，不保证落到两个仓库；若该机恰好是单 remote 多 pushurl 配置，一条 `git push <remote> master` 会同时推两边——以该机 `git remote -v` 的实际配置为准，别假设。

**发版流程**（开源要有新版本时）：
1. `git fetch <gitee>` → `git status -sb` 看本地 vs `<gitee>/master` 是否**同一 tip**；本地落后则 `git merge --ff-only <gitee>/master` 快进。
2. 保证 **本地 == Gitee == 最新一致**：本地有未推提交先 `git push <gitee> master`。
3. 同步 GitHub：`git push <github> master`（若该机用多 pushurl 单 remote，这步已被第 2 步顺带完成，用 SHA 校验确认即可）。
4. 打 tag（**只 GitHub**，Gitee 无 tag）：在与两边一致的 master tip 上 `git tag -a vX.Y.Z -m "vX.Y.Z"`，再 `git push <github> vX.Y.Z`。
5. 发 Release（**只 GitHub**）：`gh release create vX.Y.Z --repo imqi1-github/imqi1-cms --title "vX.Y.Z-主题更新" --notes-file ...`。

**别搞混**：Gitee 是最早的数据源（写得早、最有），GitHub 是**对外发布面**（一版本一 release）。两个仓库要**分别确认推送结果**；tag 不会自动同步到 Gitee，别指望一条命令把它带过去。

**推送校验**：Gitee push 输出里的 `remote: Powered by GITEE.COM` 只是 Gitee 自己的成功响应，**不是** GitHub 镜像通知，看到它不代表已同步到 GitHub。需要确认双端一致时，分别 `git ls-remote <gitee-url> refs/heads/master` 与 `git ls-remote <github-url> refs/heads/master` 拿 tip SHA，两边一致才算同步完成。

## 宝塔 API 白名单是动态 IP

部署 `restart:server` 报 `IP校验失败,您的访问IP为[...]`：本机动态公网 IP 变了，白名单里还是旧 IP（同网段不代表同 IP）。宝塔每次 API 调用都实时读 `/www/server/panel/config/api.json` 的 `limit_addr`，改文件即生效、无需重启面板；改前先备份。

**Why:** 不通过面板 UI 也能补白名单，否则部署会卡在最后的重启步骤。

**How to apply:** SSH 把当前 IP 追加进 `limit_addr`（Node fetch 可能走 IPv6，IPv4/IPv6 都要加，旧条目可留）→ 重跑 `bun run restart:server`。别在未加 IP 时反复重试：连续 20 次失败会封 1 小时。

## MCP 运维工具组（MCP_OPS_TOKEN 门禁）

2026-10-06 给 `/mcp`（生产公开端点）加了 5 个运维工具：`get_system_status` / `get_recent_logs` / `get_content_stats` / `get_cache_info` / `clear_cache`，全部在 `server/utils/mcp-tools.ts` 的 `registerOpsTools()`。

**Why:** 站主想让 AI agent 通过 MCP 直接排查线上问题（日志/缓存/DB 状态），但 `/mcp` 是无鉴权公开端点，日志和系统信息含 IP 等敏感数据，绝不能裸暴露。

**How to apply:**
- 门禁 = 运行环境变量 `MCP_OPS_TOKEN`（.env.example 有说明，compose 经 `env_file: ../.env` 自动进容器）。**未配置时运维工具整个不注册（fail-closed，同 mini-auth 策略）**；配置后每个工具入参必须带 `token`，`verifyOpsToken()` 用 timingSafeEqual 定长比较。token 每请求从 `process.env` 现读，生产补配无需重新构建。
- `clear_cache` 是全部 20 个工具里**唯一非 readOnly**（`destructiveHint: true` + 入参 `confirm: true` 双确认）；清的是缓存、自动重建，属安全可逆，其余运维工具全 `readOnlyHint: true`。缓存清理复用 `content-cache.ts` 的 `scanAndUnlink`（已导出）与 `invalidateContentCaches()`（pages target，`cleared:-1` 表示全组，与 admin 端语义一致）；`countKeysByPattern` 是同文件新增的只计数 SCAN。
- `get_recent_logs` 类别白名单直接取 `LOG_TAG_LABELS` 的键（与 log.ts 落盘子目录同名），date 入参正则 `^\d{4}-\d{2}-\d{2}$`——两道防线防路径穿越；每行 4000 字符截断 + 总量 256KB 兜底防撑爆模型上下文。log.ts 的 `dateKey` 为此导出。
- `get_cache_info` 统计的键前缀是**真实 Redis 键**：`nitro:routes:`（ISR 整页缓存，冒号分隔）、`search:`、`custom:`、`error:notify:`、`rl:mcp:post:`——**`rl:` 是 rate-limit.ts 内部加的前缀**（key 传 `mcp:post:${ip}`，实际键是 `rl:mcp:post:...`），别按传入 key 原样猜。
- 单测 `test/unit/server/utils/mcp-tools.test.ts`：mock 了 `#server/utils/redis`（handler-map 假 redis，仿 fake-prisma 模式）；**`process.env.LOGS_DIR` 必须在 `await import("#server/utils/mcp-tools")` 之前设**（log.ts 的 `LOGS_DIR_RESOLVED` 模块加载时解析），指到 tmpdir 写确定性日志文件；注册契约断言「未配 token 15 个 / 配了 20 个」。

## /link-audit 友链订阅合规审查

本项目有 `/link-audit` skill（`.agents/skills/link-audit/`）：审查友链与订阅源是否有违法违规内容，防止大陆备案站点被连带污染。链路 = `collect.ts`（采集）→ `snapshot.ts`（抓取落盘文本快照）→ **`baidu-audit.ts`（百度内容审核判定）** → `report.ts`（渲染报告）→ 可选处置（禁用友链/删除订阅）。

**用户强原则（2026-10-29 明确）**：**仓库里不放任何违规关键词/词表**——「污染视线」；且**不做模型/agent 复核**，判定只走百度内容审核。故脚本只做搬运与机审映射，仓库内无任何词表。

**结论映射（确定性，无模型打分）**：百度 `conclusionType` 2=不合规→置信度 0.90、3=疑似→0.65、1=合规→不进清单、0/缺失=未覆盖。位置 = 命中词 + 字符区间（用 keyword 在快照正文里**实搜**定位，百度 `positions` 字段语义不稳）+ 风险子类 + `logId`（留档凭证）。可选 `$WORK/verdicts.json` 可人工标注覆盖判定（标误报则移出清单）。


**踩过的坑**：
- 线上 `/api/*` 走 `referer-check` 中间件，缺 `Referer` 或域名不在白名单 → **403**（不是 404/500）。`collect.ts` 必须带 `Referer: <base>/`。
- `/api/mini/*` 生产环境要 HMAC 签名（`MINI_API_SECRET` 未配则 fail-closed 401）→ **线上模式拿不到订阅源地址**（`/api/subscribes` 只给文章不给源 URL），完整审计必须 `--source local`。
- `links` / `subscribes` / `subscribeposts` 的列名是 **camelCase**（`"isModification"`、`"modificationStatus"`、`"subscribeId"`、`"pubDate"`），不是 snake_case；`desc` 是 PG 保留字，要写 `"desc"`。
- 本站 `/subscribes` 只渲染**每源最新 10 篇、全站最新 30 篇**（`server/utils/rss.ts` `getSubscribePosts` 末尾 `slice(0, 30)`）→ 快照按 pubDate 倒序取每源最近 N 篇即覆盖展示窗口。
- **订阅的标题与摘要直接渲染在 `app/pages/subscribes.vue`** → 订阅违规内容是「直接呈现」风险（会被收录、可被举证），比友链外链更直接，这是审订阅的重点理由。
- 处置要走 **admin API**（`PATCH /api/admin/links/:id/toggle`、`DELETE /api/admin/subscribes/:id`）才会失效 ISR 缓存（`LINKS_CACHE_ROUTES`=/links,/map；`SUBSCRIBE_CACHE_ROUTES`=/,/subscribes,/map）；直接改库则缓存里仍是旧页面。删订阅**不可逆**（级联删 `subscribeposts`）。
- 快照与报告落在**系统临时目录**（仓库外），抓到的正文不写进项目目录。
- 快照里除对方页面外，还额外落 `00-info.txt`——**本站自己展示**的友链名称/描述、订阅源名称（直接渲染在 `/links`、`/subscribes` 上，风险最直接），一并送审。

**百度内容审核（已接进 skill，机审做定位器、模型做定性）**：
- 站内**早已启用**百度审核（评论审核在用）：`informations` 表存 `baiduApiKey`/`baiduSecretKey`，开关 `moderationApiType="2"`；skill 的 `baidu-audit.ts` 凭证优先级 = 进程环境 → skill `.env.local` → DB `informations`（都取不到则跳过机审）。
- 接口 = **自定义文本审核 v2 同步版** `text_censor/v2/user_defined`（与 `server/utils/baidu-audit.ts` 同源）；**v1 通用版 `text_censor/v1/audit` 实测报 `Unsupported openapi method`，不通**。
- **单条长度上限实测只有 6000~8000 字符**（超限 `282909 text overlength`），官方文档标称 20000 不准 → 按 UTF-8 **字节**切块（12000B）+ 超长自动二分。
- 响应结构：`data[].hits[].wordHitPositions[]` 带 `keyword`/`labelDesc`/`subLabelDesc`/`positions`(字符区间)/`details[]`，`data[].msg` 是风险描述，顶层 `conclusionType`(1合规 2不合规 3疑似)/`log_id`；`positions` 语义不稳，**用 keyword 在块文本里实搜定位更准**。
- **全量实测（2026-10-29，40 目标/392 快照）：34 个目标被机审标记，逐条看上下文后几乎无一可直接下线**——误报形态：站点名+域名→「网址不合规」、友链板块词→「兼职代理」、纯数字串→「涉政/领导人」、AI 创作与日常动作类表述→「涉黄」、口语感叹词→「辱骂」、拼接词→「歧视」。故报告「建议」列按命中子类分级（高危子类标**优先**复核），**机审结论不构成下线建议**，真信号是「上下文为违规内容本体」。
- **博客语境误报极高**（实测正常技术博客被判「不合规」）：站点名+域名→「网址不合规」、"友情链接"→「兼职代理/联系方式-网址」、数字串→「领导人-正向」、"主打一个/内卷"→「网络黑话烂梗」、"命运"→「封建迷信」、网盘链接→「禁止投放广告」→ **机审只能当定位器，不能当判决**，定性必须模型复核。
- skill 的密钥文件用 `.env.local`（已被 `.gitignore` 的 `.env.*` 覆盖），模板命名 `.env.example`（被 `!.env.example` 放行）——不用改 .gitignore。⚠️ **`.env.example` 会被 git 跟踪，真实密钥只能放 `.env.local`**（模板里只留空值）。

**审查范围（用户 2026-10-29 明确）**：**只判各友链/订阅源「自己的内容」**——对方页面里的友链区、外链聚合、留言板属于他们的责任，不记到本站头上。`lib.ts` 的 `maskThirdParty()` 在抓取阶段屏蔽：站外链接条目（锚文本 + 紧跟的「｜描述」文案）、友链/导航/朋友圈类板块（标题到下一个同级标题）、评论区/留言板；每个目标屏蔽数量记在 manifest `notes`。仍审：我们自己展示的友链名称/描述与订阅源名称（`00-info.txt`）+ 对方自己的首页/文章/订阅文章。实测张洪Heo 一个站就屏蔽掉 814 处站外链接条目、4 个友链板块、80 个留言区——**不收窄范围的话，几乎每个站都会因「他们友链区里的灰产站」被误判**。

## /audit Skill 体检流程

本项目有 `/audit` skill（`.agents/skills/audit/SKILL.md`）：先列目录 → 套 AGENTS.md 硬性约定 + 记忆约定 → 读逻辑找真 bug → 用选择题问用户修哪些 → `bunx eslint` + `bunx nuxi typecheck` → chrome-devtools / playwright 真浏览器实测。与 `/review`(只扫约定只报告)、`/check`(只 lint/typecheck) 分工。

**它固化的运行时事实（都是踩过的坑）**：
- dev server 常驻 `http://localhost:3000`，**绑定 `[::1]`**——`localhost` 可解析、`127.0.0.1` 不通；Nuxt dev lock 是项目级的，已有 dev 在跑时重复 `bun run dev` 会被挡（换端口也不行），直接用已跑的那个即可。**用户自起与 Agent 自起共用 3000：有服务就复用，没服务才自启，绝不 kill 已在跑的 dev。**（跨域常驻版见 [[agent-dev-port]]）
- 后台登录 `admin / 123456`（`db:init` 种子）；后台页未登录会 302 到 `/login?to=...`。
- chrome-devtools MCP 报 `browser already running for chrome-profile` → 有残留进程锁，杀掉该 chrome-devtools-mcp 浏览器进程，或回退 playwright MCP。
- 测试产物 `.playwright-mcp` / `.playwright` 已 gitignore。

**大目录审计技巧（2026-08 用过）**：`server/api/admin`（61 文件）、`server/utils`+`server/types`（39 文件）这种量级用 **Workflow** 并行：按域分 ~8-12 个 finder 只读找问题 → 每个 finding 交给独立 agent 对抗复核，最后 AskUserQuestion 定修复范围。纯读阶段天然可并行；只有修复后要浏览器实测才受单端登录/会话约束。

**验证取舍**：`server/utils`/`server/types` 等**后端/非 handler** 改动（无 UI 可交互）可只跑 `bunx eslint` + `bunx nuxi typecheck`，不必真浏览器实测（用户 2026-08-25 明确「修改完后不用实测」）；**页面/交互类**审计才需 chrome-devtools/playwright 实测，且后台单端登录须用 `scripts/audit-shared-session.sh` 共享会话或单会话登录。改完务必确认 `nuxi typecheck` 只报**自己改的文件**，别把 batch-2（另一会话）在途代码的报错揽到自己头上。

## 教程以文档站为权威

用户 2026-11-07 明确：**「以后我的所有教程全放在文档站内」**。据此把根 `README.md` 从 912 行压到 ~50 行，只保留：项目定位一句话、能力 bullet、6 步本地快速开始、参与贡献、License。

**Why:** 教程散在两处会漂移（旧 README 的 lint 命令、端口、脚本清单已与源码不符）。文档站是唯一权威副本，README 只当 GitHub 落地页。

**How to apply:**

- 写教程 → 文档站仓库 `X:/imqi1-docs`，正文放 `content/**/*.mdx`；**路由 = 文件路径**（`content/basics/config.mdx` → `/basics/config`），加页后对照 `src/generated/content-manifest.json` 的 `route` 列表核对链接，别凭印象写路径。
- 根 README 只留链接，不复述步骤。
- 已迁走的旧章节：开发/生产环境搭建、Docker 部署、EdgeOne CDN 接入、`site.config.ts` 全表、package.json 全表、小程序详解、更新日志导入格式、实况照片压缩、IP 查询、故障排查表、宝塔装 PostgreSQL。
- `docker/README.md` 已缩成**纯指针**（连两套版本的说明都没有），全部内容在文档站 `/deployment/docker`（两套版本选择、build-arg、运行时覆盖、数据卷与会话、运维命令）。仓库里不再写任何部署文档 —— 根 README 与 docker/README 同此口径。
- ⚠️ **写完务必 `git status` 核实新文件在、`MEMORY.md` 索引行在**——并发写入可能覆盖刚写的内容，被覆盖就重写。

## 依赖升级与 bun audit

五个子工程（根 / desktop / mini / test / scripts）各有独立 `package.json` + `bun.lock`，GitHub Dependabot 对每个 lockfile 都会报，排查口径与 Dependabot 一致的是 `bun audit`：

- **audit 必须指定 npmjs registry**：本机 registry 是 npmmirror，其 `/-/npm/v1/security/advisories/bulk` 返回 404，要跑 `bun audit --registry https://registry.npmjs.org`（每个子目录各跑一次）。
- **根目录 `bun update` 前先停 `bun run dev`**：nitropack 已加载 `@rollup/rollup-win32-x64-msvc` 原生 DLL，Windows 下覆盖报 EPERM，还会留下半空的 `node_modules/nitropack/node_modules/rollup`；残留目录删掉后再 `bun install` 才能过 postinstall。
- **被上游精确锁死的传递依赖用 `overrides`**（根/mini/desktop 都已用）：bun 支持 `"parent>child"` 嵌套语法，`path-to-regexp`/`send` 这类新旧 API 不兼容的包**必须**嵌套限定到 `express>`，否则会把 vite/express 5 等新版消费方一起拖坏；minimatch（有 `^1.x` 远古消费方）和 `@intlify/*`（dcloud 内部多包精确互锁）不要全局 override。
- **markdown-it 15 自带类型**：根目录已升 15 并移除 `@types/markdown-it`；默认导出只是构造函数值，实例类型用命名导出 `type MarkdownIt`；`attrGet()` 返回 `string | number | null`，取 `src`/`href` 时要 `typeof === "string"` 或 `String()` 收窄；`@shikijs/markdown-it` 依赖 ^15，若根目录停在 14 会出现两套类型打架。
- **mini `bun run lint` 自带 `--fix`**：eslint-plugin-vue 的 `singleline/multiline-html-element-content-newline` 会把 `<text>{{ x }}</text>` 拆成三行，行首行尾空白会改变表情混排排版；已把 `text` 加进两条规则的 `ignores`，新增行内容器同样要加。
- **desktop**：electron / electron-builder 的 `allowScripts` 键是 `electron@<精确版本>`，升 electron 后要同步改键名，否则 postinstall 不跑、`dist/electron.exe` 缺失（补救：`node node_modules/electron/install.js`）。
- **scripts 的 ffmpeg-static 需 `trustedDependencies`**：bun 默认阻止依赖的 install 脚本，`scripts/package.json` 已声明 `"trustedDependencies": ["ffmpeg-static"]` 放行二进制下载；下载走 GitHub 慢时用 `FFMPEG_BINARIES_URL=https://registry.npmmirror.com/-/binary/ffmpeg-static node scripts/node_modules/ffmpeg-static/install.js`。