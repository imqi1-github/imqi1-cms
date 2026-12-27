# imqi1 — Nuxt 4 站点仓库指南

> 面向 Claude/vibe coding 的项目说明。每会话自动加载。踩坑细节见 `.claude/memory/`。

## 一句话
Nuxt 4 前端（`app/`）+ Nitro API（`server/`）+ uni-app 小程序（`mini/`）+ Prisma/PostgreSQL + 高德地图。包管理器 **bun@1.4**（`package.json` 的 `packageManager` 钉死；README 写 ≥1.3 是下限）。

## 常用命令
- 装依赖 / 初始化：`bun install`（触发 `nuxt prepare`）
- 本地开发：`bun run dev`（app + nitro 同起）
- 构建：`bun run build`（= `nuxt build`；hash 由 nuxt.config `genBuildHash()` 生成、作 CDN 目录 `static/<hash>`，产物进 `.output/`；`postbuild` 跑 `copy-data.ts` + `update-sw-cdn.ts` → 写 `.output/build-hash.json` + 更新 sw.js CDN 引用）。构建哈希**不进 `__NUXT__`**（`runtimeConfig.public` 已清空、`buildHash` 非 public），由 `/api/site` 下发、前端 `useSiteSettings` 读取。
- 静态预览：`bun run generate` / `preview`，`bun run serve`（本地 file-server）
- 测试：`bun run test` 跑 `test/` 下全部（用 `bun:test`，零依赖、TypeScript 原生）；支持 `bun run test <pattern>` 指定文件 / 用 `-t "用例名"` 过滤；`--coverage` 出 bun:test 自带覆盖率报告。测试内用 `#shared/#server/#test` 别名导入（勿写多层相对路径）；Nitro 自动导入的运行时替身在 `test/helpers/nitro-globals.ts`。E2E（Playwright）：`bun run test:e2e`（首跑前置 `test:e2e:install` 装依赖 + `bun run --cwd test e2e:browsers` 装浏览器，后者内置 npmmirror 镜像），复用常驻 dev `localhost:3001`、无服务自启；`bun run test` 不收集 `test/e2e`（bun test 会误收 `*.spec.ts`，已在 `scripts/test.ts` ignore）。第三方冒烟：`bun run test:e2e:smoke`（只跑 `test/e2e/smoke/`，COS/高德/百度/SMTP/GitHub 真服务轻量探活；会登录 admin 踢现有后台会话；发版前手动跑）
- 小程序：`bun run mini:dev:h5` / `mini:dev:mp-weixin` / `mini:dev:mp-alipay`
- 桌面助手（独立 Electron 工程，用 bun 装依赖）：`cd desktop && bun install && bun run dev`；打包 `bun run dist`（产物 `desktop/release/`）
- 数据库：`bun run prisma:generate` / `prisma:studio`；初始化 `bun run db:init`
- 运维：`bun run upload:cos` / `upload:server` / `compress:livephoto` / `clear:redis` / `reset:password`

**校验 Nuxt 改动**：先 `pwd` 确认在项目根，再 `bun run lint` / `bun run typecheck`（= `bunx nuxi typecheck`，根 vue-tsc 不走 .nuxt/tsconfig 会漏报）/ `bun run tailwindcss:lint`；`bun run check` 一次跑完三项。小程序校验：`bun run mini:lint` / `mini:type-check`。

## 目录结构
- `app/` — Nuxt 前端：`pages/`（路由）、`components/`、`composables/`、`types/apis`（~ 导入）、`shiki`、`router.options.ts`
- `server/` — Nitro：`api/` + `routes/`、`middleware/`、`plugins/`、`utils/`、`types/apis`（#server 导入）、`lib/`
- `shared/` — 跨 bundle 共享（runtimeConfig、`redis-config.ts`、amap、emoji、city-coords…）。**注意 app 与 nitro 各内联一份 → 模块级单例坑，见记忆**
- `test/` — 分级测试（`bun:test`）：`unit/`（单元测，镜像源 `unit/app`、`unit/server`、`unit/shared`，`unit/real/` 测真实现不 mock）、`integration/`（真 DB：`db/` Prisma 集成测 + `real/` 真 handler 流程）、`e2e/`（Playwright）；`helpers/`、`types/`、`zz-late/`（mock 泄漏防御纵深）保持顶层。**测试专用依赖在 `test/package.json`**（happy-dom/bun-types/@playwright/test，`bun run test:e2e:install` 独立装，不进根 `bun install`，模式同 `scripts/package.json`）；`bun-types` 类型定义在 `test/tsconfig.json` 独立挂载，**不动 `.nuxt/tsconfig.*`**（Nuxt prepare 会重写）
- `mini/` — uni-app 小程序：`IS_H5` + 运行时 if 分流（`min` 端无 v-html，表情/视频特殊)。**是 git 子模块**（公有 gitee `imqi1-mini`）：克隆/换机后为空目录，先 `git submodule update --init --recursive` 再跑 `mini:*`。
- `desktop/` — 站主桌面助手（Electron + TypeScript，源码分发）：托盘常驻、15s 心跳上报状态；`/api/agent/*` 用 `.env` 的 `OWNER_AGENT_TOKEN` 做 Bearer 鉴权，状态存进程内存不落库；独立 `package.json`/`tsconfig`，不在主仓库 lint/typecheck 范围。
- `prisma/`、`server/types` — 数据层
- `scripts/` — 运维脚本（init-db、reset-password、upload-cos、compress-livephoto、generate-nginx-conf）+ `test.ts` 测试入口（透传 `bun run test [args...]`）。**重依赖（ffmpeg-static/cos-nodejs-sdk-v5/ssh2-sftp-client/pg/tsx 等）在 `scripts/package.json`、不进根 `bun install`**；首跑 `upload:cos`/`upload:server`/`compress:livephoto`/`reset:password`/`db:init` 前置一次 `bun run scripts:install`。
- `docker/` — **两套显式版本（带/不带 Redis）**,无 COMPOSE_PROFILES;运行 `docker compose --env-file .env -f docker/docker-compose.yml` / `docker/docker-compose.noredis.yml`
- `lib/`、`public/`（素材目录在 `app/assets`；`logs/` 已 gitignored）

## 硬性约定（必须遵守）
1. **公开接口白名单** — 前台任何 `findMany` 必带 `select` 或逐字段构造响应，禁 `...row`。隐私 + 内部审核字段都算泄露。
2. **Admin 写接口必带 CSRF** — `/api/admin/*` POST/PUT/DELETE 走 `validateCsrfToken`（POST/PUT 从 body `csrfToken`，DELETE 从 header `x-csrf-token`）；catch 别吞 400/404。
3. **DB 改动** — 禁用 `migrate dev/reset`（会 reset 丢数据）。schema 变更走 db execute 或 `scripts/` 里幂等 tsx，**库变更由站主手动执行**（DDL 单一来源是 `scripts/init-db.sql`，勿另写一次性迁移脚本）。**库名以 .env `DB_NAME` 为准**（本机真值 `imqi1` = 开发库；测试库 `imqi1_test` 由 `test/helpers/bun-preload.ts` 强制注入，永不误清开发库；`imqi1-cms` / `imqi1-old` / 旧名 imqi1-nodejs 是历史快照/旧名，别碰）；docker-compose 的 `POSTGRES_DB` 取 `${DB_NAME:-imqi1-cms}`（无 .env 时的兜底默认）。
4. **类型放独立文件** — 前端 `app/types/apis`、服务端 `server/types/apis`，不在 .ts/.vue 内联 interface/type；API 端到端类型用 Nuxt 内置 InternalApi，入参加 zod 局部 `z.infer`。
5. **敏感配置运行时化** — redis/amap key 等走构建期烘焙或 env 注入（`shared/redis-config.ts`），别写死在前端/后端分支里。
6. **注释与记忆不写历史沿革** — 代码注释与 `.claude/memory/` 只写**当前仍成立的结论/约束**：禁「x 月 x 日定稿」「YYYY-MM-DD 修/改」「迁自旧版 xx」「上次智能体改过 / 按用户要求调整」等落款或迁移叙述（溯源交给 git）；因 Agent/用户要求而改动的代码不补复述代码行为的解释性注释，注释只留非显而易见的「为什么」且每条最多一行。细则见 `.claude/memory/code-comments-should-be-concise.md`。

## 记忆库（重要，先查再改）
项目踩坑/规范细节存在 **`.claude/memory/`**（git 跟踪），两层结构：

- `MEMORY.md` = 每会话自动加载的**常驻索引**：13 条「跨任务都可能踩」的约定（各占一个单文件）+ 域索引表 + 维护约定
- `domains/<域>.md` = 按域合并的踩坑（testing / e2e / nuxt / editor / media / mini / map / security / cache / ops / db / desktop），每个文件顶部有「本域索引」

涉及 Nuxt 双 bundle 单例、AMap zooms/complete、Tiptap link/markdown、mini 端、admin CSRF、auth 回跳 fullPath、公开接口白名单等时，**先按 `MEMORY.md` 的域索引读对应 `domains/<域>.md` 再动手**。新记忆默认追加进域文件，只有跨任务都踩的才进常驻区（细则见 `.claude/memory/README.md`）。

> auto-memory 只从**用户级目录**加载（`~/.claude/projects/<路径派生ID>/memory/`，ID 由项目路径派生，**随机器/路径不同——勿在文件里写死**）。本机该目录是 `.claude/memory` 的**目录联接（junction）**，两边同一份、只写仓库这份即可；换机或移动仓库后联接失效，按 `.claude/memory/README.md` 里的 PowerShell 一行重建。
