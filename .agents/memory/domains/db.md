---
name: domain-db
description: Prisma 关系键与 adapter 依赖、schema 归属指纹、init-db 序列、测试 fake 与列长上限
metadata:
  type: project
---

# 数据库：Prisma / schema / 初始化

> 何时读：改 `prisma/schema.prisma`、`scripts/init-db.sql`、DB 相关测试前。

## 本域索引

- **Prisma 关系键重命名坑** — 批量改标识符时 Prisma 关系键（join 模型上是单数 content）会被误改，typecheck/build 全绿也抓不到，只运行时 500；改完必须启 dev 逐个 curl API
- **Prisma adapter 的 transitive deps 要显式兜底** — @prisma/adapter-pg 的 postgres-array 等可能被 prune 漏装而生产崩 ⇒ 把必带包显式列进根 dependencies，升级后复查
- **schema 归属指纹** — prisma/schema.prisma 首行是 SHA-256 前缀的归属证据；结构性改动必须刷新（算法在文件里），刻意不留脚本
- **init-db 显式 cid 不推进 SERIAL** — PG 显式值插入不调 nextval ⇒ 测试里 create 不带 cid 会撞 P2002；resetDb 后要 setval 或让表空
- **getSiteSettings 走 findMany 不是 findUnique** — 测它或用 siteUrl 的端点时 fake 必须注册 informations.findMany 返数组；漏注册会静默走 defaults 兜底

## Prisma 关系键重命名坑

posts→contents 重命名时,`post`→`content` 那趟把 Prisma **关系过滤键**也误改了:`contentrelations`/`contentattachments`/`contenttravels` 这些 join 模型上,指向 contents 的关系字段是**单数** `content`(schema 关系命名),但 where/orderBy 里被错写成 `contents:`。表现为分类/标签页 `prisma.contentrelations.count()` 运行时 500:`Unknown argument 'contents'. Did you mean 'content'?`。已修:category/tag 的 `[slug]/contents.get.ts` 里 count 的 where。

**Why:** Prisma 的 `where`/`orderBy` input 类型宽松,多余的 relation key 不触发 TS 编译错误——`vue-tsc --build` 全绿也可能有这个 bug。它只在运行时炸。区分:`content:`/`contents:` 作为**响应体键**(return 的对象)是安全的、随便改;作为 **prisma 查询里的关系键**必须匹配 schema 字段名(join 模型上是单数 content)。

**How to apply:** 任何跨文件批量改标识符后,除了 `bunx vue-tsc --build --force` + `bunx eslint .` + `bun run build`,**必须启 dev server 逐个打 API**(`curl -o /dev/null -w "%{http_code}"`)——尤其是走 contentrelations/join 模型的端点(category/tag/mini/footprint/travels)。校验时 grep `\bcontents:\s*\{` in server/,逐个确认是响应键还是 prisma 关系键。

## Prisma adapter 的 transitive deps 要显式兜底

`@prisma/adapter-pg` 的 dependencies 里写了 `postgres-array`，lockfile 也有，但生产 `node_modules/@prisma/adapter-pg` 在、`node_modules/postgres-array` 缺 ⇒ 报 `ERR_MODULE_NOT_FOUND: Cannot find package 'postgres-array' imported from .../@prisma/adapter-pg/dist/index.mjs`。

**Why:** Prisma 7 的 driver adapter 切到 ESM 子包后，上游 transitive 解析比旧 PrismaClient 更脆 —— 任何"清理式"运维（`npm prune`、手工清理、上传只挑部分包）都可能漏一个，生产即崩。

**How to apply:**
- 兜底：`bun install --frozen-lockfile --production`（与 Dockerfile 的 `--ignore-scripts` 一致）能补回；防复发则把必带包（`postgres-array`、`postgres-bytea`、`postgres-date`、`postgres-interval`、`pg-types`）**显式列进根 `dependencies`**（当前已列 `postgres-array@3.0.4`）。
- 升级 `@prisma/adapter-pg` / 任何 `@prisma/adapter-*` 后，检查新增的 transitive deps，把生产路径上必带的显式列进根依赖。

## schema 归属指纹

`prisma/schema.prisma` 首行（generator 块之前）固定一行注释：`// schema-fingerprint: 8831164081fcb4bc`（SHA-256 前 16 字符）。**改动 schema（增删字段、改类型、改索引、改 `map:`、改 model/字段名）必须同步刷新这个哈希。**

**Why:** 防「fork 后删 LICENSE / 改字符串 / 重命名变量却仍保留 DB schema」这种归属被洗掉的情况；与 AGPL v3 §13（网络服务须公开源码）的法律杠杆配合。

**刷新算法**（手算或临时一次性脚本，未保留工具）：
1. 读 schema.prisma；2. 剥掉所有 `//` 与 `/* */` 注释；3. 删 `generator {}` / `datasource {}` 块；
4. 按 `{}` 深度配对提取每个 `model X { ... }` 体，体内逐行解析字段（`name type modifiers`，合并空白）与块级 `@@index` / `@@unique` / `@@id`；
5. model 按名 `localeCompare` 排序，model 内字段与块级属性各自排序；
6. `JSON.stringify(models)` → `createHash('sha256').update(...).digest('hex').slice(0, 16)`。

注释、空白、默认值字符串变化不影响哈希（会被规范化）。

**刻意不保留 `scripts/schema-fingerprint.ts`**：刷新频率极低（仅结构性改动），临时写一次性脚本更轻。

相关：`domains/db.md` 的「Prisma 关系键重命名坑」

## init-db 显式 cid 不推进 SERIAL

`scripts/init-db.sql` 给 `contents`/`metas` 等表种子数据时**显式指定 id**（`INSERT INTO "contents" ("cid", ...) VALUES (...)`）。PostgreSQL 的 `SERIAL` 在显式值插入时**不调 `nextval()`、序列不推进**（只有 `nextval()` 才推进）。

**后果：** 真实 DB 集成测里 `resetDb()`（`TRUNCATE ... RESTART IDENTITY CASCADE`）把序列拨回 1 并删掉种子行，随后 init-db 的 `ON CONFLICT DO NOTHING` 又插回 `cid=1`（表空时必插）→ 序列仍是 1 → Prisma `db.contents.create()` 不带 cid 时取 `nextval()` = 1 → 撞已存在的 cid=1 → **P2002 / `Unique constraint failed on 'contents_pkey'`**。

**How to apply:**
- 修法 A：测试里**先 resetDb 再 seedContent**（`test/real/db/_smoke.test.ts` 已这样写）。
- 修法 B：`resetDb()` 在 TRUNCATE 后显式 `setval('contents_cid_seq', 1, false)`，让序列从 1 重新开始（更彻底，测试无需手动先 reset）。
- 修法 C：init-db.sql 改成不显式给 id（破坏 seed 的确定性，下游关联的 cid/mid 引用要跟着改）。
- 排查：看到 `contents_pkey` / `metas_pkey` + P2002，先怀疑「init-db 显式 id + 测试顺序」，别急着改代码。

相关：[[db-migration-disconnected]]

## getSiteSettings 走 findMany 不是 findUnique

`server/utils/siteSettings.ts` 的 `getSiteSettings()` 走 **`prisma.informations.findMany({ where: { key: { in: Object.keys(defaults) } } })`**（批量取 settings 再合并 defaults），**不是** `findUnique`。

**Why:** `--isolate` 之后 mock handler 只在当前测试文件可见，每个文件必须自己注册用到的 model.method。之前靠别的文件模块级注册的 `informations.findMany` 跨文件共享才"能用"，`--isolate` 切断共享后拿不到 handler → `findMany` 返 null → catch 兜底返 defaults（siteUrl 落到 siteConfig.site.url）→ 测试期望值失败。

**How to apply:**
- 测 `getSiteSettings` 或用 siteUrl 的端点（sitemap/feed）时：`sharedFake.on("informations", "findMany", async () => [{ key: "siteUrl", value: "..." }, ...])`，返**数组**（每个 key 一条 row）。
- `findUnique` 只用于按主键查单条的场景（`sessionStoreType`、`commentAvatarService` 用它是对的）。
- 写 mock 前先看被测源码调哪个方法：`grep -n "prisma.informations" server/utils/siteSettings.ts`。
- 调试时若返回的 siteUrl/字段不符预期但没报错 ⇒ 多半是漏注册 handler，优先怀疑 `findMany`。

相关：`domains/testing.md` 的「bun test 加 --isolate 根治跨文件污染」
