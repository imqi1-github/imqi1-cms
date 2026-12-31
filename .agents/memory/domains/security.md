---
name: domain-security
description: 会话与登录安全不变式、路径穿越、SSRF 判定、SSR 内部密钥、TRUSTED_PROXY、COS 签名、admin 页面审计坑
metadata:
  type: project
---

# 安全：会话 / 鉴权 / SSRF / 代理 / 签名 / admin 审计

> 何时读：改 auth、session、urlGuard、safe-fetch、ip-match、admin 写接口、COS 签名前。

## 本域索引

- **auth 会话层安全不变式** — sessionId/authCode 用 crypto.randomBytes；登录响应字段白名单；login-rate-limit 按 IP 限流（Redis 优先+内存兜底）；redirectTo 走白名单防开放重定向
- **auth 回跳用 fullPath 不是 path** — 用 to.fullPath 而非 to.path（丢 query ⇒ cid 没了 ⇒ 编辑器空载）；用对象式 navigateTo({path,query:{to:fullPath}})，别字符串拼 encodeURIComponent
- **session 文件存储路径穿越** — sessionId 来自 cookie 未净化，`session=../../package` 可读/删任意 .json；cleanup() 曾是死代码致过期会话泄漏，已在 getSessionStore 内按 TTL 节流触发
- **urlGuard IPv6 SSRF 判定** — Node URL 把 IPv4 映射成 hex `::ffff:a9fe:a9fe` ⇒ IPv6 按 CIDR 判而非字符串前缀；DNS rebinding 由 safe-fetch.ts 钉 IP 封掉（fetch 须从 undici 导入）；新外联一律走 fetchPublicUrl
- **SSR 内部请求密钥不再回落公开常量** — x-ssr-internal-request 曾回落源码里写死的常量（公开=可伪造绕过 referer 门禁）⇒ 改启动时写 process.env 随机兜底，两侧取不到就不放行；发起端在 app bundle、校验端在 nitro bundle，只能靠进程级 process.env
- **TRUSTED_PROXY 支持 CIDR + Docker 下 IP 塌缩** — 匹配逻辑在 server/utils/ip-match.ts；Docker 端口映射下对端是网桥网关非 loopback，不配则限流键塌缩成一个；ISR 文件缓存故意不挂卷；**CDN（EdgeOne）在源站 nginx 前面时**，nginx vhost 必须有 `set_real_ip_from <CDN 回源段>` + `real_ip_header X-Forwarded-For`（`bun run nginx:generate` 读 `DEPLOY_TRUSTED_PROXY`），否则 `$remote_addr` 是 CDN 节点、`X-Real-IP` 传给 node 的也是节点 IP，全站访客共用一个登录限流键；EdgeOne 免费版拿不到回源段时改走回源校验——通过后 `EO-Connecting-IP` 由 origin-verify 写入 context、`getClientIp` 优先取（见 `domains/cache.md` 的「回源校验」）
- **COS 签名三坑** — Node fetch 禁设 Date/Host 且别纳入签名 headerList（否则 403），只签 content-md5/content-type；SignKey/q-signature/Authorization 别 console.log（600s 窗口可伪造 PUT/DELETE）
- **admin 页面审计九坑** — csrfToken 空仍发写请求（写函入口 !csrfToken 守卫 + 服务端硬防线）；双击重复提交用 submitting ref；列表竞态用 fetchSeq；URL page 负数 Math.max(1,..)；content-categories 缺 metas type 过滤；status || 吞 0；破坏性确认全 useConfirm

## auth 会话层安全不变式

`server/lib/auth.ts` 与登录链路的不可回退不变式：

1. **`generateSessionId` / `generateAuthCode` 必须用 `crypto.randomBytes(32).toString("base64url")`**，绝不能用 `Math.random()` + `Date.now()`（可预测 → 会话预测/劫持）。参考 `server/utils/csrf.ts` 的 `generateCsrfToken`。base64url 字符集 `[A-Za-z0-9_-]` 对 cookie 值、文件名（FileSessionStore 的 `${sessionId}.json`）、DB 主键都安全（旧的 base64 含 `+/` 对文件名是隐患）。

2. **登录响应必须字段白名单**：`setSession` 返回值带 `authCode`（单端登录内部标记），`login.post.ts` 不能直接 `return { user: sessionUser }`，要显式挑 `{uid,name,nickname,mail,avatar}`。同原则见 [[public-api-explicit-field-whitelist]]、`verify.get.ts`/`me.get.ts`。

3. **`server/utils/login-rate-limit.ts` 是按 IP 的限流器，Redis 优先、内存兜底**（窗口 5 次/15 分，锁 15 分）。有 Redis 时用 `INCR`+`EXPIRE` 持久计数（跨重启、多实例共享）；Redis 未配置或抛异常才回落进程内存 Map（重启清零、单实例），异常被 try/catch 兜住**不阻断登录**。`login.post.ts` 在 CSRF 之前调 `checkLoginRateLimit`（洪水请求最早被拒），失败调 `recordLoginFailure`，成功调 `resetLoginAttempts`；判定是否要「自适应验证码」用 `hasRecentFailures`。新增鉴权端点（2FA、改密、找回）复用此 util。

4. **`login.post.ts` 有占位 bcrypt（dummy hash）**：用户不存在分支也跑一次 `verifyPassword` 拉平时延，避免基于响应快慢的用户名枚举；dummy hash 懒加载只算一次。

5. **「系统是否已初始化可登录用户」（hasUser）在 `/api/auth/verify` 的响应里**（无独立探针接口）。`verify.get.ts` 未登录分支查 `users.count()` 返回 `hasUser`，已登录分支字面量 `hasUser:true`（免查询、统一 shape）；`login.vue` 的 `onMounted` 从 verify 响应取 `hasUser`。权衡：hasUser 随这个公开接口暴露，但「管理员存在」本就是公开事实，换少一个常驻探测端点更值得。前端类型 `AuthVerifyResponse` 在 `app/types/apis/auth.d.ts`。

6. **登录页 `redirectTo` 只允许站内绝对路径**（`login.vue`）：条件为**正则白名单** `/^\/[a-zA-Z0-9/?#&=_%.\-:@~]+$/` **且** `!to.startsWith('//')` **且** `!to.includes('\\')`，否则回落 `/admin`。白名单为拒控制字符（`%00` 等）、空白、反斜杠这类**浏览器规范化差异绕过**（`/\evil.com`、含 `\n\t` 的 payload）；`//` 与 `\` 两条是双保险。Nuxt 的 navigateTo 本已挡外链，这是防御性二次清洗。

7. **2FA 第二因素一次性（`server/utils/login-replay-guard.ts`）**：challenge 是无状态 HMAC，用过后要把「已消费」标记写进**会话存储**（随 sessionStoreType 走 memory/file/database），同一 uid 的同一 TOTP 时间步也只接受一次；标记键名只能含 `[a-z0-9-]`——file 存储直接拼文件名，冒号在 NTFS 上是数据流分隔符。测试里多条用例会在同一 30 秒步内对 uid=1 建会话，beforeEach 须 `resetSessionStore()` 清标记，否则互相判成重放。`2fa/verify` 与 login 一样要 CSRF（login.vue 第二步也带 csrfToken）。停用 2FA 要连库里的 `trusted_devices` 一起撤回，只删 cookie 的话重新启用后旧设备仍免第二因素。

8. **改密与 session 配置**：`users/[id].put` 提供新密码必须带 `oldPassword` 并 bcrypt 校验，成功后 `rotateAuthCode()` 旋转 `auth_code`（当前会话同步新值保持登录，其它设备失效）。`getSessionStore()` 对 storeType 查库结果缓存 60 秒（每个鉴权请求都会经过它），`settings.post` 改 `sessionStoreType` 后必须调 `resetSessionStoreCache()`，否则最多 1 分钟才切换。

相关：[[admin-write-api-csrf-required]]、[[admin-write-catch-swallow-pattern]]（login.post.ts 的 try/catch 同范式：带 statusCode 的业务错误原样抛）、`domains/cache.md` 的「Redis 配置源头、构建期烘焙与开关影响面」

## auth 回跳用 fullPath 不是 path

`app/middleware/auth.global.ts` 里 5 处 `return navigateTo("/login?to=" + encodeURIComponent(to.X))`,X 必须是 **`to.fullPath`** 不能是 `to.path`——`RouteLocationNormalized.path` 只含路径**不含 query**,`fullPath` 才是路径+query+hash。

**症状与原因的解耦(排查关键)**:访问 `/admin/contents/edit?cid=1008` 时 session 过期 → 中间件用 `to.path`=`/admin/contents/edit`(cid 丢了)重定向到 login → 登录后 `navigateTo(route.query.to)` 回到**无 cid 的新建文章页 → 编辑器空载**。症状("登录后编辑器空白")完全不指向"重定向中间件丢了 query",极易误判成编辑器/fetchContent 的 bug。先看 URL bar 的 cid 在不在,再回溯 login 的 `to` 参数。

**别用字符串拼接 `"/login?to="+encodeURIComponent(fullPath)`**:`navigateTo` 会把字符串经 `ufo` parse→re-serialize 一遍,`encodeURIComponent` 的编码被吃掉,Location 头变成 `/login?to=/admin/contents/edit?cid=1008`(第二个 `?` 裸着)。这虽然 RFC3986 合法(query 内允许未编码 `?`,只禁 `#`,且 fullPath 不带裸 `#`),标准 `URL`/Vue Router 解析也能还原 cid,但误导且脆弱。用对象式 `navigateTo({ path:"/login", query:{ to: to.fullPath } })`,让 ufo 处理序列化(它对 query 值里的 `/` `?` `=` 同样不编码,输出相同但语义干净)。

`app/pages/login.vue` 的 `redirectTo` 防开放重定向校验(**正则白名单** `/^\/[a-zA-Z0-9/?#&=_%.\-:@~]+$/` + `!to.startsWith('//')` + `!to.includes('\\')`)对含 query 的 fullPath 同样放行,无需改。相关:`domains/security.md` 的「auth 会话层安全不变式」。

## session 文件存储路径穿越

`server/utils/session-store.ts` 的 `FileSessionStore.getFilePath` 直接 `path.join(dir, `${sessionId}.json`)`,而 sessionId 来自客户端 `session` cookie(`auth.ts` `getCookie`)。未净化时 `session=../../package` 会拼出项目根下的 `package.json`,`get()` 读取、`delete()` 删除任意 `.json`(默认 storeType 恰是 `file`)。2026-08-25 已改为 `path.basename(sessionId)`(或加 `/^[A-Za-z0-9_-]{1,64}$/` 白名单,匹配 generateSessionId 的 base64url 字符集)。

另:三处 `cleanup()`(Memory/File/Database)原为死代码——过期 session 只在再次 get() 时懒清,长期运行 Memory Map / `.sessions/` 目录 / MySQL sessions 表无限增长。已改为 `getSessionStore()` 内 TTL 节流(10 分钟)触发 fire-and-forget。关联 `domains/security.md` 的「auth 会话层安全不变式」。

## urlGuard IPv6 SSRF 判定

`server/utils/urlGuard.ts` 的 `isPrivateIp` IPv6 分支要点：

- **Node WHATWG URL 会把 IPv4 映射地址规范化成十六进制**：`http://[::ffff:169.254.169.254]/` → hostname `[::ffff:a9fe:a9fe]`。只匹配点分十进制 `/::ffff:a.b.c.d$/` 会漏判 hex 形式 ⇒ 云元数据 `169.254.169.254` 直达。
- **`fe80` 前缀只覆盖 fe80::/10 的一小段**：链路本地应 `(parts[0] & 0xffc0) === 0xfe80`（fe81…febf 也是），唯一本地用 `(parts[0] & 0xfe00) === 0xfc00`。
- **正确做法**：展开 IPv6 为 8 组（处理 `::` 压缩）后按 CIDR 判定；内嵌 IPv4（含 hex 形式）还原成点分交给 IPv4 逻辑。**别用字符串 startsWith/===**。
  展开函数 `expandIpv6` 在 **`server/utils/ip-match.ts`**，供本模块与 `TRUSTED_PROXY` 白名单共用（见 `domains/security.md` 的「TRUSTED_PROXY 支持 CIDR + Docker 下 IP 塌缩」）；本文件显式 import 它。

### DNS rebinding（TOCTOU）已封

`server/utils/safe-fetch.ts` 的 `fetchPublicUrl` 用 undici 自定义 dispatcher 把连接**钉定到已校验的公网 IP**（`Agent.connect.lookup` 固定返回 `resolvePublicIps` 的结果，fetch 不再二次解析 DNS）；重定向走 `redirect:"manual"`，**每跳重新 SSRF 校验 + 重新钉 IP**。消费方：rss.ts / check-link.get.ts / links.post.ts。

⇒ **新外联消费方一律走 `fetchPublicUrl`**，别直接 fetch 用户提供的 URL。

### safe-fetch 的 undici 双份坑

那里 `fetch` 必须从 **`undici` 包导入**、不能要全局 fetch —— 全局 fetch 由 Node 内置的另一份 undici 提供，本包 `Agent` 当 dispatcher 传给它会抛 `UND_ERR_INVALID_ARG: invalid onRequestStart method`，**所有服务端外联（友链检测/RSS 抓取）全量失败**且报错不指向根因。

## SSR 内部请求密钥不再回落公开常量

`x-ssr-internal-request` 头用于让**服务端自己的 SSR 请求**绕过 referer 门禁。发起端 `app/utils/internal-request.ts`（只在 `import.meta.server` 时返回该头，客户端返回 `{}`）、校验端 `server/middleware/referer-check.ts`（dev 下整段跳过）。

**为什么不能各写各的随机值**：发起端在 app bundle、校验端在 nitro bundle，**模块级状态互不可见**（与 `domains/nuxt.md` 的「Nuxt SSR/API 双 bundle 单例坑」 同一个坑）。所以两侧各自 `randomBytes` 必然不一致 → SSR 内部请求全部 403。密钥必须落在**进程级共享的 `process.env`** 上：`server/plugins/ssr-internal-secret.ts` 在启动时写入，两侧随后读到的就是同一个值。

**原 bug（2026-09-14 修）**：两处都 `process.env.SSR_INTERNAL_REQUEST_SECRET || "imqi1-cms-ssr-internal-request"` —— 那个常量**写在本公开仓库的源码里**，等于把门禁钥匙摆在明处：任何人发这个头就能绕过 referer 校验。现改为未配置则启动时 `randomBytes(32)` 写入 `process.env`；两侧都去掉常量回落，取不到就不放行（fail-closed）。与 `server/utils/security-token.ts` 对 `LOGIN_SECRET` 的兜底策略对齐：**宁可每次启动换密钥，也不留公开常量**。密钥随重启变化无副作用——两侧同进程总是一起变。

**app 侧 `process.env.X` 不会被 Vite 内联**（实测产物 `chunks/build/server.mjs` 里是 `process.env.SSR_INTERNAL_REQUEST_SECRET` 运行时读取，非 `||` 常量），所以插件启动时写入对两侧同时生效——这是整个方案成立的前提。

**验证方式**（本仓库无测试框架）：`bun run build` 后 `NODE_ENV=production NITRO_PORT=3100 node .output/server/index.mjs`，再 curl `/api/<任意路径>`（403=门禁拦住，404=过了门禁但无此路由）：
- 不设 env + 带旧的公开常量 → 必须 **403**（修复后的关键证据）
- `SSR_INTERNAL_REQUEST_SECRET=xxx` + 带 `xxx` → 不 403；带错值/旧常量 → 403

公开 URL 白名单（`siteConfig.security.allowedRefererDomains`）是同一道 referer 门禁的另一半。

**新增 SSR 内 useFetch 必带 `headers: getInternalRequestHeaders()`**（2026-10-07 实锤）：v1.2.0 五个列表页拉 `/api/likes/counts` 全漏了这个头 → SSR 内部请求无 Referer 无密钥 → 生产全部 403 → 首页/归档/分类/标签/搜索点赞数恒「暂无点赞」；浏览器内 fetch 有 Referer 正常，所以只有 SSR 烘焙的数据是坏的。**dev 下 referer-check 整段跳过，本地永远复现不了**。修复：列表接口直接内联 `like_num`（Prisma `_count`，与 `comment_num` 同语义），取消独立拉取；`/api/likes/counts` 仅剩 admin 客户端在用（浏览器 Referer 放行）。曾用 sed 停补丁给生产 nitro.mjs 的 referer-check 加 `/api/likes/` 白名单过渡（编译产物未压缩、锚点唯一可 patch，但下次全量发版自动覆盖）。

## TRUSTED_PROXY 支持 CIDR + Docker 下 IP 塌缩

`TRUSTED_PROXY`（`server/utils/client-ip.ts` 的受信代理白名单）**原先只做精确字符串匹配**（`allow.includes(peer)`），填网段无效——2026-09-14 改为支持单个 IP 或 CIDR。匹配逻辑抽到 `server/utils/ip-match.ts` 的 `matchIpPattern`；`expandIpv6` 从 `urlGuard.ts` 搬到同一模块共用（避免两份 IPv6 展开各写各的）。全程按字节比对，并把 `::ffff:a.b.c.d` 及 Node 规范化出的 hex 写法（`::ffff:a9fe:a9fe`）归一成 4 字节——**否则 IPv6 socket 下的对端永远匹配不上 IPv4 网段**（同类坑见 `domains/security.md` 的「urlGuard IPv6 SSRF 判定」）。

**为什么必须支持网段**：Docker 端口映射下，宿主 nginx 回源到容器时，容器看到的对端是 **docker 网桥网关，不是 loopback**（实测：默认 bridge `172.17.0.1`，compose 的自定义网桥 `172.26.0.1`/`172.26.0.0/16`）。对端既非 loopback 又不在白名单 → 转发头被丢弃 → 所有访客 IP 塌缩成那个网关地址：评论入库 IP 全一样、足迹去重把所有访客当同一人、**限流键全塌缩成一个**（一个人狂试密码能把全站登录一起锁死）。而且网段由 docker **动态分配**，写死单个 IP 换个环境/换台机器就失效，且**静默失效**（不报错，只是 IP 一直在塌缩）。故 Docker/云 LB/远程 nginx 场景直接填网段，如 `TRUSTED_PROXY=172.16.0.0/12`（覆盖 docker 默认私有段）。

裸机宝塔（本机 nginx）对端是 `127.0.0.1`，走 `isLoopback` 分支，**免配**。

**别跟 `domains/cache.md` 的「Redis 配置源头、构建期烘焙与开关影响面」 之外的另一个同名物混**：`DEPLOY_TRUSTED_PROXY` 是喂给 nginx `set_real_ip_from` 的，一直是支持 CIDR 的；`TRUSTED_PROXY` 才是应用侧那个。两个名字像、语义不同。

**验证方式**（本仓库无测试框架）：`bun -e` 直接跑 util。注意 `getClientIp` 依赖 Nitro 自动导入的 `getHeader`，在 Nitro 外调用要先挂 `globalThis.getHeader = (e, n) => e.node.req.headers[n.toLowerCase()]`，再用 `{ context: { clientAddress: peer }, node: { req: { socket: { remoteAddress: peer }, headers } } }` 造事件、改 `process.env.TRUSTED_PROXY` 逐条断言。

呼应：Docker 部署里 `.sessions`（后台 `sessionStoreType=file` 时的会话落盘处）**已挂具名卷 `sessions-data`**（2026-09-14 补）——之前没挂，`up -d --build` 重建容器会掉登录态。**该卷的属主继承自 Dockerfile 预建并 `chown node:node` 的 `/app/.sessions`**，所以那行 chown 不能删（实测：去掉后卷是 root 属主，非 root 的 node 用户写 `Permission denied`）。两套 compose 项目名同为 `imqi1-cms`，故卷名相同、两套之间切换共享数据。ISR 的文件系统缓存（非 Redis 时 `./.nitro/cache`）**故意不挂**——它是缓存、重建后重新生成才对。

## COS 签名三坑

`server/utils/cos.ts` 生成腾讯云 COS 签名(官方 v5 算法),三个坑(2026-08-25 批3 修):

1. **别把 `date`/`host` 纳入签名的 headerList。** Node/undici 的 `fetch` 按 WHATWG 把 `Date`/`Host` 列为禁设头静默剥离(HTTP Date 不会补发、Host 由传输层按 URL 自动重建)。签名基于「实际发送的头」重算,若签了 Date 而请求里没有 → COS 验签失败 403。只签 fetch 会真正发送的 `content-md5`/`content-type` 即可(md5 用 `createHash("md5").update(buf).digest("base64")`)。要签任意头须改用 `http/https.request` 或官方 `cos-nodejs-sdk`。
2. **别把签名产物 `console.log`。** `SignKey`(HMAC-SHA1(SecretKey,keyTime))、`Authorization`(含 `q-ak=SecretId`、`q-signature`)、`StringToSign` 都不是可公开的——打进 stdout 后,读到日志者可在 600s 签名窗口内伪造对 COS 的 PUT/DELETE。日志只记非敏感摘要(Bucket/Region/文件名/状态码)。
3. **一次请求只读一次配置。** `getCosConfig()/getCosDomain()` 各查一次 informations 表;`uploadToCOS/deleteFromCOS` 若再叠 `validateCosConfig` 会重复查库。让 getCosDomain 接受 `existingConfig` 参数、hot path 只取一份 config+domain。

## admin 页面审计九坑

`app/pages/admin/` 18 个 Vue 页全量审计（workflow 逐文件 + 对抗核验）后，反复出现的坑（属「症状不指向、lint/typecheck 抓不到」类），2026-08-25 已修：

1. **csrfToken 空仍发写请求**：`csrfToken=ref("")` 只在 onMounted 的 `/api/csrf/token` 成功后赋值；该请求失败则所有 POST/PUT/DELETE 发空 token → 服务端 `validateCsrfToken` 必然 403，用户只看到笼统「xx失败」。修复=各写函数入口 `if(!csrfToken.value){ toast.error('会话已失效，请刷新'); return }`（`contents/edit` 抽 `ensureCsrf()`；其余页内联）。服务端是硬防线，这层纯 UX。
2. **双击/并发重复提交**：add/edit/delete/toggle 无 `submitting/deleting` 守卫 + 按钮无 `:disabled` → 双击发两次 non-idempotent POST/DELETE（建重复友链/订阅/页面、或 delete 二次命中 P2025 报「删除失败」）。修复=`submitting/deleting` ref + `if(x) return` + `finally` 复位 + 按钮 `:disabled`。
3. **列表请求竞态**：fetchContents/fetchComments/fetchPages/loadSubscribes 并发触发（筛/翻页/onMounted）无序号守卫 → 慢旧响应覆盖新数据、loading 被旧请求置 false。修复=`const seq=++fetchSeq` + 写前 `if(seq!==fetchSeq) return` + `finally` 仅最新复位。
4. **URL page 负数/越界未钳制**：`parseInt(route.query.page)||1` 拦不住 `-1`（真值）→ 服务端 skip 为负 → Prisma 抛错/空列表/`第 -1 / X 页`。修复=入口 `page=Math.max(1,...)`。服务端同样要 clamp。
5. **数据关联污染**：`content-categories/[id].get.ts` 的 `contentrelations.findMany` where 缺 `metas:{type:'category'}`（content-tags 有 `type:'tag'`）→ 前端 `selectedCategoryIds` 混入标签 mid → 保存把标签写成 category 关联。修复=服务端对齐加 `metas:{type:'category'}`（根治）。**改 Prisma 关系键/类型过滤务必读 sibling 接口对齐**。
6. **status `||` 吞 0**：`content.status || '已发布'`——status=0(草稿) falsy→显示「已发布」，=1→渲染数字「1」。修复=`status===1?'已发布':'草稿'`。数值布尔别用 `||`。
7. **破坏性确认**：删除/重置/导入一律 `useConfirm()` + 全局 `<ConfirmDialog>`；唯一手写 Dialog 的 settings（reset/import）已换。`subscribes.deleteSubscribe` 曾无确认。
8. **页面/文章判定**：attachments/[id] 曾靠独立 `pages?pageSize=999` 的 pageCidSet 判 type（可失败/截断/吞错→误跳编辑器）。修复=detail GET select 加 `type`，前端读 `content.type===1`。
9. **其它**：`cache` 旅行地图 keyword `map`→`/map`（`*map*` 误伤 `/sitemap`）；`syncRelations` PATCH 用已持久化 `attachment.name` 防带未保存 name；`pages/edit` 命中非 type=1 记录(文章)则拦下跳文章编辑器（防保存把文章转页面）；`users.fetchUser` 失败要错误态+重试（勿固定 spinner）；`bar(set/get)`/`page` 等 NaN/越界钳制。

**验证**：`bunx eslint app/pages/admin` + `bunx nuxi typecheck` exit 0；浏览器登录 admin/123456，仪表盘/links/subscribes/settings/categories/contents/comments/`contents/edit?cid=1` 全 0 报错；`/api/admin/content-categories/1` 只返回 `["category"]`。参见 [[admin-write-catch-swallow-pattern]] [[admin-write-api-csrf-required]] `domains/ops.md` 的「/audit Skill 体检流程」。
