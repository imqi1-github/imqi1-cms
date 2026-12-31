---
name: domain-mini
description: mini 端评论开关与表情混排、页面标题边距、HMAC 签名定位、评论内容存储
metadata:
  type: project
---

# 小程序（uni-app）

> 何时读：改 `mini/`、mini 端 API、评论渲染前。

## 本域索引

- **小程序评论独立开关** — `features.miniComment` 是构建期开关，独立于后台 commentEnabled；false 时 comments.get 返空、comments.post 返 403；miniApi 只控制小程序 API 是否打包
- **小程序评论表情混排** — mini 无 v-html 且 `<text>` 不能嵌 `<image>`，行内表情靠 parseCommentContent 切 token 分段渲染；mini 无 shared 别名，emojis.json 与 EMOJI_CATEGORIES 手动同步（capoo 扩展名不统一，必查表）
- **小程序页面标题左边距** — 列表/聚合页 `.title-bar` 左右 padding 统一 24rpx（40 24 8）；卡片式头部自成 40rpx 体系不纳入；新增列表页别再写 40rpx
- **mini 端 HMAC 签名是防滥用非强认证** — /api/mini/* 密钥可被反编译提取是有意取舍（勿报高危）；生产未配 MINI_API_SECRET 时 fail-closed 401，dev 跳过；nonce 防重放是单实例内存，多副本需迁 Redis
- **设计 token 走 App.vue CSS 变量，卡片/按压态用 uni.scss mixin** — 颜色/圆角/阴影/字号/间距只在 `App.vue` 的 `page {}` 定义（含暗色覆盖），页面禁止写死 rpx 圆角与 hex；可点 `view` 必带 `hover-class="x--press"`（小程序 `:active` 不生效）
- **评论内容：入库纯文本 + 渲染转义一次** — 入库存纯文本（DOMPurify 空标签表 + decodeEntities），渲染只转义一次；换行存 \n，主站靠 EmojiParser 的 whitespace-pre-wrap 显示；裸链须在原文上匹配

## 小程序评论独立开关

小程序评论开关是构建期配置 `site.config.ts` 的 `features.miniComment`，默认值为 `true`。它与后台 `informations.commentEnabled` 是两个独立开关：后者只控制主站评论区，前者控制 `/api/mini/comments` 和 `/api/mini/messages-config` 的小程序评论、留言展示与写入。

`features.miniComment=false` 时，`server/api/mini/comments.get.ts` 返回空列表和 `commentEnabled:false`，`server/api/mini/comments.post.ts` 返回 403，`server/api/mini/messages-config.get.ts` 返回 `commentEnabled:false`，小程序应隐藏评论和留言入口。

修改 `site.config.ts` 后必须重新构建主站。`miniApi` 是另一项开关，只控制 `/api/mini/**` 是否参与 Nitro 构建，不等同于评论开关。

## 小程序评论表情混排

小程序端显示含表情的评论(占位符 `:[heo-微笑]`)时:无 v-html、`<text>` 不能嵌 `<image>`,须把文本切成有序 text/emoji token 数组,`<view>` 内 `<block v-for>` 出 `<text>`(文字段)+ `<image class="inline-block;vertical-align:middle;48rpx">(表情段)。范式见 `mini/src/components/comment-node/comment-node.vue` + `mini/src/utils/emoji.ts` 的 `parseCommentContent`(用 `matchAll(/:\[([^\]]+)\]/g)` 切片,未命中表的占位符原样并入 text 段,绝不丢字)。

根相对资源路径(`/emojis/heo-sticker/微笑.png`)在小程序自己的域名下打不开,必须补全基址(http/https 绝对地址原样返回)。**小程序 CDN 域名只在 `mini/src/site.config.ts` 的 `cdnUrl` 定义一次**(字体 URL 也由它拼),勿在别处写死 `cdn.imqi1.com`;**表情图基址按 `import.meta.env.DEV` 判断**:dev 走本地服务(由 `apiBaseUrl` 去掉 `/api/mini` 得到 `http://localhost:3000`,因 CDN 上没有本地未发布的表情),生产走 `siteConfig.cdnUrl`;**链接类补全仍用 `siteConfig.siteUrl`**(markdown-nodes / changelog-entry 的 resolveHref,复制给用户打开的应是站点地址而非 CDN)。另:`<skeleton>` 等自写组件须显式 import,easycom autoscan 只在 dev 启动时扫描,新增组件目录后不重启会报 Failed to resolve component。

**Why:** 小程序组件模型与 web 差异大(text 是纯文本组件、image 默认带宽高偏块状);且 mini 是独立子项目,tsconfig 仅 include `src/`,没有 `~~`/shared/app 别名。
**How to apply:** 跨边界数据/常量手动同步复制——`app/assets/emojis.json` 复制一份到 `mini/src/assets/emojis.json`、EMOJI_CATEGORIES 常量内联进 `mini/src/utils/emoji.ts`(与 `mini/src/types/changelog.ts` 手动同步主站常量同一惯例)。注意 capoo 分类是 `.gif`、Heo/Cat 是 `.png`,扩展名不统一 → path 必须查 EMOJI_PATH_MAP 表,不能从 key 推导。同类"文字+图片行内混排"需求(如 markdown 行内表情)可复用此 token 分段范式。相关:`domains/media.md` 的「小程序实况照片点击播放」

## 小程序页面标题左边距

小程序"裸大字标题"页(归档/分类列表/分类详情/关于/足迹/更新日志/友链)顶部的 `.title-bar` 左右 padding 统一为 **24rpx**(`padding: 40rpx 24rpx 8rpx;`,top 40 / bottom 8)。新增列表/聚合页照此,别再写成 40rpx——category/detail 与 link 曾误写成 `40rpx 40rpx 8rpx` 致与基准页左对齐不一致,已修(2026-07-28)。

基准页(均已 24rpx):archive / category/index / about / travel / changelog。

另两类头部是**不同设计语言**,不纳入此统一,保持各自 40rpx:
- 留言板 `messages/index.vue` 的 `.intro`(带描述 + `background: var(--card)` + `border-bottom` 的卡片式头部);
- 文章详情 `content/detail.vue` 的 `.header`(同样卡片式,且 `.photo-meta` / `.photo-hero__caption` / 正文 `.content` 均为 40rpx 联动的通栏阅读体系,单改 header 会让标题凸出正文,要统一须 header + 正文一起动)。

首页 index 是 hero,特殊布局,不涉及。

## mini 端 HMAC 签名是防滥用非强认证

`/api/mini/*` 由 `server/middleware/mini-auth.ts` 做 HMAC-SHA256 签名校验(`server/utils/mini-auth.ts`):`stringToSign = METHOD\nPATH含查询串\ntimestamp\nnonce`,`X-Mini-Timestamp/Nonce/Sign` 三头,时间偏差 ±300s。

**定位(审计勿误报)**:mini 客户端可被反编译、`VITE_MINI_API_SECRET` 理论可提取——**这是抬高调用门槛的防滥用措施,不是不可破解的强认证**(用户有意取舍)。别把「密钥硬编码可提取」当高危漏洞报;同 [[single-user-site-invariant]] 的「语义被摊平是有意的」。

**行为链**:开发环境整段跳过 → CORS 预检(OPTIONS)放行(由 `[...].options.ts` 处理) → **生产未配置 `MINI_API_SECRET` 时 fail-closed 全部 401**(防裸奔,故生产必须配置;.env.example 默认空串)。

**nonce 防重放是模块级内存 Map**(按时间戳 TTL 修剪)——单实例约定,**多副本部署需迁 Redis**(参照 login-rate-limit 的 Redis 优先+内存兜底)。mini 客户端须与主站密钥一致(`VITE_MINI_API_SECRET` = `MINI_API_SECRET`)。

相关:`domains/security.md` 的「auth 会话层安全不变式」(同套 randomBytes/常量时间比较纪律)。

## 评论内容：入库纯文本 + 渲染转义一次

### 不变式
- **入库存纯文本**（无 HTML 标签、无 HTML 实体）：`server/utils/comment-content.ts` 的 `sanitizeCommentContent()`
  = DOMPurify `ALLOWED_TAGS: []`（剥标签，script/style 内容一并丢）+ `decodeEntities()`（`&` `<` `>` 解回字面字符）
- **渲染转义一次**：`shared/html.ts` 的 `escapeHtmlWithLinks()`；前端 `app/utils/emoji.ts` 的 `parseEmojiContent()` 在其上再把 `:[key]` 换成受控 img
- 三条写入路径统一走 `sanitizeCommentContent`：`comments.post` / `mini/comments.post` / 后台编辑 `admin/comments/[id].patch`

### 为什么（改之前的坑）
旧实现是「DOMPurify 白名单放行 p/br/strong/em/a/img/code/pre → 渲染端再全量 escapeHtml」：
1. **白名单空转**——库里 0 条评论含 `<`；标签即使入库也会被渲染端转义成字面量，等于只留了「吞标签」的副作用
2. **双重转义**——DOMPurify 把 `&` 编成 `&amp;` 存库，渲染端再转义一次 → 页面显示字面量 `&amp;` / `&lt;`
3. `SAFE_FOR_TEMPLATES: true` 直接**删掉** `{{ ... }}` / `<% ... %>` 内容；评论走 v-html，没有模板编译面，已去掉

### 换行
- 换行一直是**入库就存 `\n`**（`useEmojiRichInput.readDom` 把 `<br>` 读成 `\n`），历史 142/1238 条评论带 `\n`
- **但主站渲染把它折叠了**：`EmojiParser.vue` 的 span 必须带 `whitespace-pre-wrap`，否则 HTML 默认折叠空白，多行评论显示成一行
- 小程序端 `comment-node.vue` 本来就有 `white-space: pre-wrap`（所以两端曾不一致）
- 邮件通知要在 `server/utils/emoji-mail.ts` 的 `renderContent` 里把 `\n` 转 `<br>`
- 判据：span 的 `getBoundingClientRect().height`——pre-wrap 两行 49px vs normal 一行 23px

### 裸链
- `escapeHtmlWithLinks` 只认 http(s)（防 `javascript:` / `data:`），URL 字符集不含 CJK 与引号，尾部中英文标点不入链，括号配平时保留 `)`
- **必须在原文上匹配并分段处理**：先整体转义的话 URL 里的 `&` 变成 `&amp;`，正则会被截断
- 外链一律 `target="_blank" rel="nofollow noopener noreferrer"`

### 坑
- `shared/html.ts` 里别用 NUL 等控制字符当占位符：Windows 下 Edit/Write 会把文件当二进制拒写（改用可打印哨兵或分段实现）
- 评论相关的 e2e（`test/e2e/user-actions/comment-reply.spec.ts`）会被百度审核把 `e2e-parent-<时间戳>` 判成「疑似违规」→ 待审核不进公开列表 → 用例失败；**与代码改动无关**（stash 后基线同样失败）
- 服务端按 IP 限评论间隔 60s，连着跑两个 e2e 会撞 429

## 设计 token 与按压态

mini 端设计 token 统一定义在 `mini/src/App.vue` 的 `page {}`（`--r-sm/md/lg/pill`、`--shadow-1/2`、`--fs-xs~display`、`--sp-*`、`--border`、`--ink-2`、`--brand-soft`、`--danger`），暗色在 `prefers-color-scheme` 块里覆盖；页面/组件样式只用 `var(--…)`，不写死圆角 rpx、阴影和 hex（代码块配色、图片浮层白字、语义色标签除外）。共享 mixin 在 `mini/src/uni.scss`（`card-surface`、`press-scale`）。 视觉基线对齐 antd 默认（纯白页底、卡片靠 `--border` 浅色边框分隔、不用投影（`--shadow-1/2` 为 none）、主色 `#1677ff`、大标题下主色短下划线 `.title-bar__accent`），改 token 前先确认仍与该基线一致。

**Why:** 小程序 `view` 不响应 `:active`，按压反馈只能靠 `hover-class`；暗色模式也只跟随 CSS 变量，硬编码色不会切。
**How to apply:** 可点击的 `view` 加 `hover-class="x--press"` + `:hover-stay-time="80"`，样式里写 `&--press { @include press-scale; }`（列表行用 `background: var(--line)`）并给元素 `transition`；`<text>` 不支持 hover-class，保持原样。新增图标须加入 `mini/scripts/subset-font.py` 的 `ICONS` 并重跑，否则真机无字形。
