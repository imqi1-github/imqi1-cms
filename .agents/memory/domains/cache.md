---
name: domain-cache
description: 源站缓存键形态与精确失效、边缘/源站/短期三层与 EdgeOne 失效、Redis 构建期烘焙、WS 压测
metadata:
  type: project
---

# 缓存：Nitro 源站 / CDN 边缘 / Redis / WebSocket

> 何时读：改 routeRules 缓存、source-cache、redis 配置、EdgeOne 失效、/api/realtime 前。

## 本域索引

- **Nitro 源站缓存层：routeRules、键形态、精确失效** — node-server 只认 routeRules.cache、裸 isr 是死键；Redis 键冒号/文件键斜杠；精确失效用路径片段前缀+键后缀（驱动无关）；golden vector 测试锁算法；缓存处理器会盖掉 Cache-Control、文件驱动无 TTL（键空间无界只能 Redis）
- **页面缓存三层结构与 EdgeOne 边缘失效（现状）** — 边缘/源站/短期三层；边缘/源站两档 TTL（边缘 内容页 3600、列表页 15；源站 21600）；写库失效链 + scope 展示面；搜索缓存恒开 TTL=足迹缓存；EdgeOne API 形态与 TC3 签名；nginx 须透传 Cache-Control
- **回源校验（EdgeOne 免费版没有源站防护，用回源密钥头替代）** — EO 规则「修改 HTTP 回源请求头」必须选「设置」；开关/头名/旁路在 `site.config.ts` 的 `edgeone.originVerify`，模式默认取它、可被 `.env` 的 `ORIGIN_VERIFY_MODE` 覆盖，密钥只走 `.env` 的 `ORIGIN_VERIFY_SECRETS`，未配置即关闭；不能按 loopback 放行；首次上线先 `mode=log`；校验通过后 `EO-Connecting-IP` 直接作访客 IP
- **Redis 配置源头、构建期烘焙与开关影响面** — 默认值在 site.config build.redis，构建期烘焙进 runtimeConfig+nitro，开发恒 null；Docker 两套 compose 即开关；开关不影响页面内容，只换短期缓存与限流的后端
- **WebSocket 并发只在 dev 代理层 ECONNRESET** — /api/realtime 突发 ~200 连接时 Nuxt dev 的升级代理抛 read ECONNRESET（非业务代码）；生产 1000 连接实测全部返回快照/pong 且无未处理拒绝 ⇒ 压测用生产构建，dev 报错别当回归

## Nitro 源站缓存层：routeRules、键形态、精确失效

### 一、routeRules：只有 `cache` 对象有效

- **node-server 预设（裸机与 Docker 同）只消费 `routeRules.cache`**（`nitropack/dist/runtime/internal/app.mjs` 的 `if (routeRules.cache)` 才包装处理器）。**裸 `isr: N` 是死键** —— 只有 Vercel/Netlify/Zeabur 等 serverless preset 消费它。
- ⇒ 新增要缓存的路由时写 `cache: { maxAge, base }`（`base` 省略 = 默认 `/cache` 挂载 → 文件驱动），**不要写裸 `isr`**。`swr: N` 会被 `normalizeRouteRules` 转成 cache 对象，也可用。
- 当前配置（`nuxt.config.ts` 的 `pageCacheRules`）：**Redis 开 → `{ isr, cache: { maxAge, base: "redis" } }`；Redis 关 → `{ cache: { maxAge, base: "cache" } }`**。两种驱动都挂页面缓存 ⇒ **Redis 开关不影响页面缓存这一层**。
- `isr: false`（`/admin/**`）与 `ssr: false`（`/login`）是另一回事，仍生效。

### 二、缓存键形态（**两种驱动不同**）

| 驱动 | 键 |
|---|---|
| Redis | `nitro:routes:_:<pathFrag>.<hash>.json`（**冒号**） |
| 文件 | `.nitro/cache/nitro/routes/_/<pathFrag>.<hash>.json`（**斜杠**） |

- 源码里 group 是 `group:"nitro/routes"`（斜杠），键 = `[base, group, name, key + ".json"].join(":")`；落库时 unstorage 的 `normalizeKey` 把 `/`、`\` **全部换成 `:`** ⇒ **在失效 pattern 里写斜杠 `nitro/routes` 会 0 命中且完全静默**（曾导致 `invalidateContentCaches` 全程空转：改了内容但页面不刷新，且 `void ....catch()` 吞掉错误）。⇒ 扫键一律用 `nitro:routes`。
- `base:"redis"` 经 mount 路由被摘掉，故 Redis 键**无 `redis:` 前缀**。
- **文件驱动的 `getKeys` 无视 base、返回全部键**（Redis 驱动才按 base 过滤）⇒ 取键后必须自己再筛缓存组（`isRouteCacheKey`）。

#### 键的组成

- `pathFrag` = `decodeURI(路径)` → 剥非词字符 `\W` → **截前 16 字符**（空则 `index`）。中文 slug **必须先 decodeURI**，否则 `%` 转义片段对不上。路由片段（如 `/category/**` → `category`）只是路径片段的**前缀**。
- `hash` = `digest(完整URL)` 去掉 `-_` 后取前 10 位（`digest` 来自 **ohash**，与 nitro 内部同一实现）⇒ 可自行复现：`exactKeySuffix(url)` = `<pathFrag>.<hash>.json`。
- 源站缓存键含**完整 URL**（含查询串）⇒ 爬虫推广参数会各生成一份缓存文件 + 一次整页渲染（`server/middleware/cache-key.ts` 归一化查询串修掉）。
- 片段只取 16 字符 ⇒ **所有分类页的所有分页变体共用一个 frag** → 按路由清只能整组清；`hash` 部分能自己算出来 ⇒ 可用 `exactPaths` 精确删到某一条。

### 三、精确失效（`server/utils/source-cache.ts`）

`clearSourceCache({ routes, paths, exactPaths })`：

- 走 **`useStorage("cache")`**（不是裸 Redis SCAN）⇒ **驱动无关**：Redis 与文件驱动都能精确失效。
- 三种匹配并存：
  1. `frag.startsWith(路由片段)` —— 按路由清（粗，可能多清一条，可接受；**漏清会让旧内容挂满 TTL**）；
  2. `frag.startsWith(路径片段)` —— 按具体路径清（文章页）；
  3. `key.endsWith(exactKeySuffix(完整URL))` —— **精确到某一条**（如 `/category/note?page=2`）。
- **任何情况下都清 `api*` 键**（接口缓存随写库一起失效，否则边缘回源拿到旧 JSON）。
- `routes` 与 `paths`/`exactPaths` 都不给 = 清整组；`routes: []` = 不按路由清。
- 计数类变更（评论）用 `exactPaths` 精确删「文章所在的那一页」+ **邻页 ±1**（位次按 `create_time` 算，同秒并列会差 1）。

#### 安全网测试（改算法先看它红）

- `test/unit/server/utils/source-cache.test.ts`：**golden vector** —— `/category/note?page=2` → `categorynote.0S8nTpq2pW.json`（取自真实缓存文件）。ohash/nitro 升级导致算法漂移时这条测试先红，而不是让精确失效静默失效。
- `test/unit/server/utils/source-cache-drivers.test.ts`：文件驱动 vs Redis 驱动下**精确键 / 按路由清 / 接口键 / 关键词清**四种命中结果一致。

### 四、缓存器的挂载条件与「Cache-Control 被覆盖」

- **`routeRules.cache` 不是给路径加个键就行**：nitro 构建期靠 `extendMiddlewareWithRuleOverlaps`（`nitropack/dist/rollup/index.mjs`）为每条带 `cache` 的规则**额外插一个该路径的处理器**，运行时 `app.mjs` 才用 `getRouteRulesForPath(h.route)` 找到规则并包 `cachedEventHandler`。
  - 规则路径**必须与请求路径匹配**（`/search` 匹配 `/search`，不匹配 `/search/`）；没有对应规则 ⇒ 处理器不会被包装 ⇒ 该路径零源站缓存（响应里也不会有 `Last-Modified`）。
  - 规则带 `cache` 而**嵌套在别的带 cache 的通配规则下**（如 `/x/**` 已缓存 ⇒ `/x/y` 也被包）也会被插进去。
- **Nitro 的缓存处理器会写死 `cache-control: max-age=<源站 TTL>`，盖掉 routeRules 里的 `headers`** ⇒ 想让边缘 TTL 生效，必须在响应发出前改回来（`server/plugins/cache-control.ts` 的 `beforeResponse`；304 路径另由 `server/middleware/cache-304.ts` 修）。
  - ⇒ **「规则里写了 `no-store` 就一定不进边缘」是错的**：一旦该路径挂了 `cache`，`no-store` 会被缓存处理器覆盖，边缘反而会缓存它。
- **文件驱动没有 TTL**（`node_modules/unstorage/drivers/fs.mjs` 不处理 `ttl`）⇒ 落盘的文件**永不过期**，只靠同键覆盖。
  - ⇒ **键空间无界的路由（如 `/search?q=…`）绝不能用文件驱动**（磁盘无限增长 + 一个可被刷的 DoS 面），只能用有原生 TTL 的 Redis。

### 五、搜索页这一档（键空间无界的典型）

- `/search` 的缓存键含完整 URL（`q` 进键）⇒ 每个关键词一份，写库后**无法枚举 q 精确失效** ⇒ 只能靠 TTL 收敛：边缘 `build.searchCacheSeconds`（60s），源站缓存**只在 Redis 开启时挂**。
- 查询串归一化（`server/middleware/cache-key.ts` / `cache-canonical.ts`）只保留 `SIGNIFICANT_QUERY_PARAMS` 登记的参数 ⇒ **`/search` 必须登记 `q` 与 `type`**，漏登记会把 q 剥掉 ⇒ 所有查询共用一个缓存键 ⇒ 搜索结果串页（与 `/map` 的 `place` 同类事故）。
- **结果仍由 SSR 渲染进 HTML**（不要改成客户端拉）：边缘缓存键含 `q` ⇒ 客户端再拉一次 `/api/search` 就是第二次往返，比「首字节就带结果」慢。`/api/search` 本身进边缘缓存（浏览器每次回源验证），只在用户改关键词时才用到。
- 结果的源站缓存走 `server/utils/cache/store.ts` 的进程内 store（Redis 未启用时的兜底，TTL 10 分钟 + 上限 1 万条 + 淘汰），**不是** Nitro 的路由缓存层。

### 六、排查要点

- 验证真实键：服务器上 `redis-cli -n <db> --scan --pattern '*nitro:routes*'`（**先实扫 Redis 再改代码**，别只看 nitro 源码：源码斜杠、落库冒号）。
- 无 Redis 时看文件：`.nitro/cache/nitro/routes/_/`。
- 「改了内容但页面不刷新」的排查顺序：① 源站缓存键是否被删（`log.cache("invalidate", { cleared })` 的 cleared 数量）→ ② 边缘是否刷新成功（`log.cache("CDN 刷新", { 结果 })`）→ ③ 是否命中了错误的键形态。

相关：`domains/cache.md` 的「页面缓存三层结构与 EdgeOne 边缘失效（现状）」、`domains/cache.md` 的「Redis 配置源头、构建期烘焙与开关影响面」

## 页面缓存三层结构与 EdgeOne 边缘失效（现状）

用户 CDN = **腾讯云 EdgeOne**。页面整页缓存的主战场是**边缘缓存**；Redis 是**可选**组件（生产可以不装）。

### 一、三层结构与职责

| 层 | 实现位置 | 键/载体 | TTL |
|---|---|---|---|
| 边缘层 | EdgeOne 控制台（规则=**跟随源站 Cache-Control**） | 边缘缓存条目 | 内容页 `build.edgeCacheSeconds`=3600（1h）／列表页 `build.listPageCacheSeconds`=15／公开 API 60 |
| 源站层 | Nitro routeRules `cache`（`nuxt.config.ts` 的 `pageCacheRules`） | Redis 驱动 `nitro:routes:_:<frag>.<hash>.json` 或文件驱动 `.nitro/cache/nitro/routes/_/<frag>.<hash>.json` | 内容页 `build.pageCacheSeconds`=21600（6h） |
| 短期缓存/计数 | `server/utils/cache/store.ts`（Redis 优先 → 进程内内存回落） | `search:` / `custom:footprint` / `likes:` / `error:notify:` / `rl:` / `login:` | 各 API 自定 |

- 源站层**两种驱动都在**（Redis 开→`base:"redis"`；关→`base:"cache"`→文件驱动）。详见 `domains/cache.md` 的「Nitro 源站缓存层：routeRules、键形态、精确失效」。
- 短期缓存使用者：搜索结果（`server/api/search.get.ts`）、访客分布聚合（`server/api/footprint.get.ts`，键 `custom:footprint`，TTL 10 分钟）、点赞限速、错误通知去重；限流在 `server/utils/rate-limit.ts` / `login-rate-limit.ts`（Redis 优先、异常回落内存）。
- **TTL 档位单一来源**：`shared/cache-routes.ts` 的 `isListPageRoute()` / `isCdnCachedPage()`，nuxt.config 与运行时响应头共用（别各写一套）。
- **边缘 TTL 与源站 TTL 刻意分开**（2026-11-07）：边缘到期回源验证时命中源站缓存 → 只回 304（ETag），不重渲染 ⇒ 边缘 TTL 可以远小于源站 TTL。改边缘 TTL 不增加源站渲染量；只降源站 TTL 才会加重渲染。
- 响应头最终由 `server/plugins/cache-control.ts` 的 `beforeResponse` 决定：routeRules 的 `headers` 会被 Nitro 缓存处理器写死的 `max-age=<源站 TTL>` 覆盖，**只有 beforeResponse 能改回来**。页面 `public, max-age=0, s-maxage=<档位>`；公开 API `max-age=0, s-maxage=60`；**所有 4xx/5xx 一律 `no-store`**（边缘「默认缓存」会把无 Cache-Control 的错误响应缓存半小时）。
- 304 走不到 beforeResponse（h3 在 event.handled 时跳过）→ 由 `server/middleware/cache-304.ts` 在 `writeHead` 里按路径改写成该路径真正的边缘 TTL。

### 二、写库主动失效链（核心链路）

`server/utils/content-cache.ts` 的 `invalidateContentCaches()`，被所有写库接口调用：

1. **清源站缓存**（`server/utils/source-cache.ts` 的 `clearSourceCache`，**驱动无关**，Redis/文件都能精确失效）→ 含 `api*` 与 `search*` 键（否则边缘回源拿到旧 JSON / 旧搜索结果）。
1b. **清搜索短缓存**（`search:*` 前缀）——搜索结果是 contents/metas/comments 的派生视图，不清则改完要等搜索缓存 TTL 才搜得到。搜索缓存**始终开启**、TTL 固定 10 分钟（`SEARCH_CACHE_TTL` = 足迹缓存 TTL，后台不可配；`searchCacheEnabled`/`searchCacheExpire` 两行已从 `informations` 表删除）。
2. **排边缘刷新**（`scheduleCdnPurge`，`PURGE_DEBOUNCE_MS` = **0.5 秒**）→ 防抖窗口内合并成一次提交 → `flushCdnPurge` → `purgeCdnUrls`（精确 URL）／`purgeCdnRoutes`（目录前缀）。**原为 2 秒，理由是「编辑器自动保存会连续写库」——自动保存（`autosave.patch.ts`）根本不调 invalidateContentCaches，该理由已失效 ⇒ 缩到 0.5 秒（2026-11-08）**。

> **铁律：边缘刷了哪条，源站就得清哪条。** 否则边缘回源时源站命中旧缓存回 304 → 旧内容复活。

#### 刷新目标按「展示面」（scope）展开

`server/types/utils/content-cache.d.ts` 的 `ContentScope`：`article`（文章页）｜`card`（显示卡片的页：分类/标签/首页/归档/站点地图）｜`related`（引用了这篇文章的「相关文章」页）｜`listDir`（文章进出列表 → 页码位移）｜`fixed`（固定页与公开接口）。**不传 scopes = 保守全刷**。

- 计数类变更（评论增删/审核）显式传 `countOnly: true` → 只刷「文章所在的那一页」（`server/utils/content-urls.ts` 的 `contentListPagePaths` 按 `create_time` 位次算页码，**邻页 ±1** 兜并列）。
- 内容类变更（增删改/改分类归属/改发布状态）→ 后续页码位移 → 分类/标签目录整组刷（`LIST_EDGE_DIRECTORIES` = 2 条目录额度，低频）。
- 目标优先级：**精确 URL**（URL 池）优先，展开不了或超阈值才退回**目录前缀**（目录池紧）。`server/utils/cdn/route-url.ts`：`/xxx/**`→prefix、`/xxx`→url、空/`/**`→根 prefix；`edgeone.purge.scope="site"` → 不管什么路由都合并成一条根前缀（省额度、多回源）。
- 精确刷的文章页 URL 集合：`contentUrlPaths`（含改 slug 后的旧地址）；相关文章页按 `relatedContentPagePaths` 反查。

### 三、边缘额度模型

- 实时读 `DescribeContentQuota`（60 秒快照缓存）→ 三个池：**URL**／**目录+Host 共用**／**整站**。按**资源条目数**计（3 个目录 = 3 个额度），不是任务数。
- 额度不够 → **只提交额度内的部分**并注明未提交数量；模块级 `purgeCursor` **轮转**提交起点，保证每个目标都有机会刷到（不轮转 = 永远只刷前 N 个）。
- 剩余 <20% → 每天告警一次（`warnLowQuota`）；额度用尽 → 当天不再自动刷新（`isCdnQuotaExhausted`，按天复位），内容靠边缘 TTL 自然更新。
- 写库自动刷新默认开启（`edgeone.purge.autoPurge=false` 关闭）；后台手动刷新与 MCP `target=cdn` 不受此开关限制。

### 四、EdgeOne API 形态与签名

- **只有一个建任务接口 `CreatePurgeTask`**（service=`teo`、version=`2022-09-01`、host=`teo.tencentcloudapi.com`），用 `Type` 区分：`purge_url`（必须带协议、**不支持通配符**）／`purge_prefix`（带协议 + 结尾斜杠）／`purge_host`（只写主机名）／`purge_all`。
- 目标字段叫 **`Targets`**（不是 Urls）；返回 **`JobId`**（不是 TaskId）；状态用 `DescribePurgeTasks`（Filters 里 `job-id`，状态 processing/success/failed/timeout/canceled）。
- **TC3 签名三步派生**（`server/utils/cdn/tencent-signature.ts`）：`kDate=HMAC("TC3"+SecretKey, date)` → `kService=HMAC(kDate, service)` → `kSigning=HMAC(kService, "tc3_request")` → `signature=HMAC(kSigning, stringToSign)`。**key 与 message 写反 100% 报 `AuthFailure.SignatureFailure`**。参与签名的头 `content-type;host;x-tc-action`（官方 SDK 签 `content-type;host`，本仓默认带 action，可关）。Content-Type 必须与实际发出的头逐字一致，`x-tc-action` 在 canonical headers 里小写。
- 请求 15 秒超时；单次提交条数默认 50（`edgeone.purge.batchSize` 可调，0 = 按套餐实时读）。
- 权限 `teo:*`（策略 `QcloudTEOFullAccess`），不是 `cdn:*`。

### 五、必须同时满足的外部条件

1. **nginx 要透传源站 Cache-Control**：`scripts/generate-nginx-conf.ts` 默认强制 `no-cache, no-store, must-revalidate` 且 `proxy_hide_header Cache-Control` → 边缘缓存彻底废掉。要透传必须在 `site.config.ts` 设 `edgeone.cachePages=true` **再重新生成** nginx 配置。
2. **EdgeOne 控制台规则 = 跟随源站**（`Cache.FollowOrigin`），别用「强制 TTL」的自定义规则（会无视源站 no-store，把 `/api/csrf/token` 缓存掉并剥掉 Set-Cookie → 登录必 403）。`/admin/**`、`/login`、`/api/*` 子规则保持 `DefaultCache:off`。
3. **服务器要有刷新凭据**（`EDGEONE_*`），否则内容变更不会即时从边缘失效（`warnCdnNotConfigured` 只告警一次，别当静默）。
4. **边缘缓存键含查询串** → 站点级 `CacheKey.QueryString.Switch` 保持 on，别改成「忽略查询串」（`/category/**?page=N` 会串页）。

### 六、SSR 必须与登录态无关（缓存页面的前提）

所有随登录态变化的 UI 都在 `<ClientOnly>` 里；SSR 阶段 `isLoggedIn` 恒 false；前端零 `useCookie`。⇒ 匿名与已登录抓到的 SSR HTML 逐字节相同，边缘才能缓存页面。**以后在页面 setup 里服务端读会话并渲染用户态就会把 A 的 HTML 发给 B**。

守卫测试：`test/unit/app/ssr-user-independent-invariant.test.ts`（静态）+ `test/e2e/ssr-user-independence.spec.ts`（真 SSR 对比）。

### 七、查询串与 301 规范化

- `shared/cache-routes.ts` 的 `SIGNIFICANT_QUERY_PARAMS` 登记「会改变 SSR 输出」的参数（`/category/**`=page、`/tag/**`=page、`/map`=view+place、`/subscribes`=source、`/changelogs`=type）。**漏登记 = 源站与边缘串页**（生产真实发生过：`/map?place=` 漏登记 → 全站标题变「中街」）。
- `server/middleware/cache-canonical.ts`（生产）把不影响 SSR 的参数剥掉并 **301** 到规范 URL → 边缘只存一条缓存，精确刷新即覆盖；`server/middleware/cache-key.ts` 同步归一化源站缓存键（否则爬虫推广参数各生成一份缓存文件 + 一次整页渲染）。

### 八、启动行为（`server/plugins/cache-reset.ts`）

- **源站缓存每次启动清空**：配了 Redis → `redis.flushdb()`（清**整个 db0**）；没配 → `useStorage("cache").clear()`（文件驱动）。清空 await 完成才开始监听（否则与启动请求并发写坏 `.nitro/cache`）。
- **边缘缓存只在 buildHash 变化时刷一次**（换构建后旧 HTML 引用的 `static/<旧hash>` 资源可能已清理）；标记存 fs 挂载 `deploy/edge-cache-build-hash`，**成功才落标记**；`edgeone.purge.onStartup=false` 可关。

### 九、开发环境一律不启用（与「开发恒不启用 Redis」同口径）

边缘缓存头（`isProduction` 门控）｜短期缓存（`cacheDisabled()` 判 `NODE_ENV==="development"`）｜**CDN 刷新**（`isCdnDisabledByEnv()`——不加这道闸，本地 .env 配了密钥就会每次写库真去刷生产站，既白烧额度又可能把线上刷成旧内容）｜Redis（`getRedisConfig` 非 production 恒 null）。

### 十、已知边界与雷区

- `/search` **不进边缘**（`no-store`）；源站缓存**只在配了 Redis 时挂**（`nuxt.config.ts` 的 `/search` 规则）→ 无 Redis 时每次搜索都实打实查库 + SSR。
- **额度耗尽时内容页挂满 1 小时边缘 TTL**（列表页 15s 照常更新）；源站缓存已清（数据是新的），只是边缘手里那份旧 HTML 还在。
- ⚠️ **不要用整站刷新做兜底**：整站刷新 + 启动清空源站缓存 ⇒ 全站回源全量渲染（单页 ~411ms，156 篇连续渲染）⇒ 3.9GB 内存下曾把进程打死 → 5 分钟 502。
- 边缘是否命中看响应头 **`EO-Cache-Status`**（HIT/MISS/RefreshHit）与 **`Age`**（持续增长 = 命中缓存；改控制台规则后必须实测 Age 是否复位，否则源站的 TTL 白改）。

### 十一、配置清单（行为在 site.config，凭据在 .env）

- `site.config.ts` 的 `edgeone.purge`：`enabled`（总开关）｜`autoPurge`｜`onStartup`｜`scope`（route/site）｜`batchSize`（0 = 按套餐实时读）｜`region`｜`apiHost`（国际站 `teo.intl.tencentcloudapi.com`）。同级还有 `edgeone.redirectStatic`（未配置 `site.cdnUrl`/`DEPLOY_CDN_DOMAIN` 时自动禁用，nginx 生成脚本不再报错）、`edgeone.cachePages`、`edgeone.imageOptimize`（见 media 域）。
- `.env` 只放凭据：`EDGEONE_ZONE_ID`（必填）｜`EDGEONE_SECRET_ID` / `EDGEONE_SECRET_KEY`（可选，缺省复用 `COS_SECRET_ID` / `COS_SECRET_KEY`）｜`ORIGIN_VERIFY_SECRETS`（回源校验）｜`ORIGIN_VERIFY_MODE`（可选，覆盖回源校验模式）。
- 行为项默认只读 `site.config.ts`；回源校验模式例外，`ORIGIN_VERIFY_MODE` 有合法值时覆盖 `originVerify.mode`（nginx 生成器与 Nitro 运行时都读）；nginx 生成器仅兼容旧的 `DEPLOY_CDN_DOMAIN` / `DEPLOY_ENABLE_CDN_REDIRECT`。

密钥走**运行时环境变量**，不烘焙进产物。

相关：`domains/cache.md` 的「Redis 配置源头、构建期烘焙与开关影响面」、`domains/cache.md` 的「Nitro 源站缓存层：routeRules、键形态、精确失效」、[[site-config-values-stay-bare]]、`domains/ops.md` 的「build-hash.json 写入机制与 nitro 路径脆弱性」、`domains/ops.md` 的「MCP 运维工具组（MCP_OPS_TOKEN 门禁）」

## Redis 配置源头、构建期烘焙与开关影响面

### 一、配置源头与烘焙

- 默认值写在 **`site.config.ts` 的 `build.redis`**（`enabled` / `host` / `port` / `db`，**无 password 支持**），**没有任何 `REDIS_*_DEV/PROD` 环境变量**。
- `shared/redis-config.ts` 的 `getRedisConfig()`：
  - **只在生产生效**（`NODE_ENV !== "production"` → 恒 null，开发环境不启用 Redis）；
  - 取值优先级 = **构建期环境变量**（`REDIS_ENABLED`/`REDIS_HOST`/`REDIS_PORT`/`REDIS_DB`，**空串视为未覆盖**，数值项要显式排除 `Number("")===0`）**> site.config**；
  - `enabled` 为假或 host 为空 → 返回 null。
- 烘焙进两处（**构建期常量，改配置必须重新 build + 重新部署**）：
  1. `nuxt.config.ts` 的 `nitro.storage`（`redis` 挂载 + `cache` 挂载的驱动选择）+ `routeRules` 的 `cache.base`；
  2. `runtimeConfig.redis`（`server/utils/redis.ts` 读 `useRuntimeConfig().redis`，**运行时不读 `REDIS_*`**）。
- `enabled` 这个显式开关是必需的：host 在 site.config 里恒有值（默认 `127.0.0.1`），必须另有关断位。
- **烘焙 ≠ 不可变**：启动时 Nuxt/Nitro 还会读环境变量，前缀 `NUXT_`（Nuxt 默认）与 `NITRO_`（nitropack 里**写死、无法关闭**），键名 = 路径转大写下划线（`redis.host` → `REDIS_HOST`）。⚠️ 把外部环境整个灌进容器（`env_file`/`-e` 透传）会带进 `.env` 里的 `NUXT_*`；无前缀的 `REDIS_*` 不受影响。

### 二、Docker 两套显式版本（**不需要 COMPOSE_PROFILES**）

是否启用 Redis **只由选哪套 compose 文件决定**：

- `docker/docker-compose.yml` + `docker/Dockerfile` = 带 Redis（app + postgres + redis 服务 + redis-data 卷）。Dockerfile builder stage：`ARG REDIS_ENABLED=true` / `REDIS_HOST=redis` → `ENV` 落到构建期。
- `docker/docker-compose.noredis.yml` 继承 `docker-compose.yml` 的服务定义，只覆盖 `build.args.REDIS_ENABLED=false`（两套 compose 共用同一个 `docker/Dockerfile`）；**构建期必须关掉 Redis**（省掉 → site.config 默认值生效 → 容器去连 `127.0.0.1`（自己）并一直失败）。
- **compose 的 `build.args` 写固定字面量**，不用 `${REDIS_*:-默认}` 插值（插值会读 `--env-file .env`，残留的 `REDIS_*` 会静默改变构建结果）。改参数用 CLI `--build-arg`（能压过字面量）；⚠️ `up --build` **不接受** `--build-arg`，得先 `docker compose build --build-arg ...` 再 `up`。
- 运行统一：`docker compose --env-file .env -f docker/docker-compose.yml up -d --build`（compose 在子目录后 `.env` 不再自动读；相对路径以 compose 所在目录为基准）。
- `.dockerignore` 里 Dockerfile 模式**必须锚定根目录**（`/Dockerfile`）——patternmatcher 按 basename 匹配任意层级，裸模式会把 `docker/Dockerfile` 排除出构建上下文。
- `.dockerignore` 排除 `.env` 只影响构建上下文，不影响 compose 的 `${VAR}` 插值与 `env_file` 注入 ⇒ **DB 走运行时注入，Redis 走构建期烘焙**。
- 非 Redis 时的 ISR 文件缓存 `.nitro/cache` **故意不挂卷**（是缓存，重建后重新生成才对）。

### 三、Redis 开关的影响面（当前源码事实）

| 能力 | Redis 开 | Redis 关 | 影响内容？ |
|---|---|---|---|
| 源站页面/API 缓存（routeRules `cache`） | redis 驱动 | 文件驱动 `.nitro/cache` | ❌ 都不影响（两种驱动都在） |
| 短期缓存（搜索/足迹聚合/点赞/错误去重） | Redis | 进程内内存（`server/utils/cache/memory-store.ts`，上限 1 万条、随进程重启清零） | ❌ TTL 相同 |
| 限流 / 登录锁定 | Redis 共享（跨进程、跨重启） | 进程内（每进程一份、重启清零） | ⚠️ 单实例无差别；多副本时被稀释 N 倍 |
| `/search` 页的源站缓存 | 有（5 分钟） | **没有**（每次实查库 + SSR） | ⚠️ 结果相同，只是慢 |
| 启动清缓存 | `redis.flushdb()`（清**整个 db0**） | `useStorage("cache").clear()` | ⚠️ 同库的其他数据会被一起清掉 |
| 会话存储 | 与 Redis 无关（`sessionStoreType` = file / database） | 同 | ❌ |

⇒ **Redis 开关不改变页面内容**，只换短期缓存与限流的后端；页面缓存这一层两种驱动等价（失效逻辑刻意做成驱动无关，见 `domains/cache.md` 的「Nitro 源站缓存层：routeRules、键形态、精确失效」）。

⚠️ **「Redis 配了但连不上」≠「Redis 关」**：缓存与限流都 catch 后回落内存（功能正确），但每次访问先等 ioredis 的 connectTimeout（默认 10s）+ 3 次重试 → **比根本不配 Redis 更慢**，且日志刷屏。要关就改配置重建。

### 四、验证

- 不必 build 验证解析结果：`NODE_ENV=production bun -e 'console.log((await import("./shared/redis-config.ts")).getRedisConfig())'`（配 `REDIS_HOST=...` 等变量看覆盖效果）。
- compose 解析：`docker compose --env-file .env -f docker/... config`（纯客户端解析，daemon 不运行也可用）。
- 源站缓存落盘位置：无 Redis → `.nitro/cache/nitro/routes/_/<frag>.<hash>.json`；有 Redis → `nitro:routes:_:<frag>.<hash>.json`。

### 十二、回源校验（EdgeOne 免费版没有源站防护，用回源密钥头替代）

EdgeOne 免费版 **源站防护（回源 IP 白名单）不可用**，连回源 IP 段 API 也不开放；官方文档自己给的替代路线是「回源鉴权：回源时携带自定义鉴权信息，由源站校验」。

- **EO 侧**：规则引擎「修改 HTTP 回源请求头」匹配站点 HOST，类型必须是**「设置」**——「增加」会把客户端自带的同名头一并透传，源站先读到客户端那条就绕过了。头名默认 `x-eo-origin-auth`（`site.config.ts` 的 `edgeone.originVerify.header`），值 = `.env` 里 `ORIGIN_VERIFY_SECRETS` 之一。免费版有 20 条规则配额，支持该操作与回源 HTTPS。
- **源站两道闸，同一份 `edgeone.originVerify` 配置**：`scripts/generate-nginx-conf.ts` 生成逐把 `if ($http_x = "…") { set $origin_verify_ok 1; }` 精确比较（不用正则：正则得把头值与 `$uri` 拼进一个变量，前缀碰撞可绕过），无密钥直连在 nginx 就 403；`server/middleware/origin-verify.ts` 是 Nitro 最终防线，覆盖 docker 直接映射端口的部署。**两者都要配**：只配 nginx 时 docker 直连裸奔，只配 Nitro 时静态文件（sw.js/robots.txt 由 nginx 直出）不受保护。
- **未配置密钥或 `enabled=false` = 不启用**，dev 零影响。**旁路只有两种**：SSR 内部头 `x-ssr-internal-request`（否则 SSR 内 `$fetch` 全部 403）、`originVerify.bypassPaths` 精确路径（直连源站的健康检查）。**不能按「对端 loopback 放行」**——nginx 反代下所有请求对端都是 127.0.0.1，一放行就全废。
- **首次上线先用 `originVerify.mode="log"`**（或 `.env` 设 `ORIGIN_VERIFY_MODE=log` 覆盖；nginx 生成器与 Nitro 运行时都读，改后需重新生成 nginx 并重启），nginx 不拦截、Nitro 只记 app 日志，确认日志里没有 EO 回源请求再切 `enforce`；enforce 下 EO 规则误删/头名打错 = EO 回源全部 403，边缘缓存 TTL 到期（内容页 1h、列表 15s）后整站不可用。
- **轮换零停机**：密钥支持逗号分隔多把 → EO 先改成新值 → `.env` 含新旧两把并重载 → 再删旧。生成的 nginx 片段与 Nitro 同一份配置，改完必须 `bun run nginx:generate` 重新上传。
- **附带收益**：`EO-Connecting-IP` 是 EO 禁改的预设头，回源身份确认后即可信 → 中间件写入 `event.context.originVerifiedClientIp`，`getClientIp` 优先取它。免费版拿不到回源段、`DEPLOY_TRUSTED_PROXY` 填不了，这是生产上拿到真实访客 IP 的唯一可靠来源（限流键、评论 IP、足迹去重都靠它）。

相关：`domains/cache.md` 的「页面缓存三层结构与 EdgeOne 边缘失效（现状）」、`domains/cache.md` 的「Nitro 源站缓存层：routeRules、键形态、精确失效」、`domains/security.md` 的「TRUSTED_PROXY 支持 CIDR + Docker 下 IP 塌缩」、[[post-change-lint-chain]]

## WebSocket 并发只在 dev 代理层 ECONNRESET

`/api/realtime` 在 Nuxt dev 下突发建连约 200 条会触发 `[unhandledRejection] read ECONNRESET`（来自 nitropack `DevServer.handleUpgrade` 的裸 promise，Nuxt CLI 只打印并可能重启 dev），栈里没有业务 handler 帧；生产 `node .output/server/index.mjs` 用 1000 条连接实测：快照 515ms 全部返回、总数广播 864ms、1000 个 ping 全 pong、断开后归零，进程无任何 unhandledRejection。

**Why:** 该错误是 Nitro dev 的 worker 升级代理没接住 socket reset，不代表业务代码或生产会崩；生产由 `trapUnhandledNodeErrors` 只记日志。

**How to apply:** 验证 WebSocket 并发稳定性要用生产构建（`bun run build` + `node .output/server/index.mjs`），别拿 dev 的 ECONNRESET 当回归；压测脚本用不同 `x-forwarded-for` 规避每 IP 60 条/分钟的连接上限。相关 `domains/nuxt.md` 的「Nuxt SSR/API 双 bundle 单例坑」。
