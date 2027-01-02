---
name: domain-mini
description: mini 端评论开关与表情混排、页面边距与 UnoCSS 约定、HMAC 签名定位、评论内容存储
metadata:
  type: project
---

# 小程序（uni-app）

> 何时读：改 `mini/`、mini 端 API、评论渲染前。

## 本域索引

- **小程序评论独立开关** — `features.miniComment` 是构建期开关，独立于后台 commentEnabled；false 时 comments.get 返空、comments.post 返 403；miniApi 只控制小程序 API 是否打包
- **小程序评论表情混排** — mini 无 v-html 且 `<text>` 不能嵌 `<image>`，行内表情靠 parseCommentContent 切 token 分段渲染；mini 无 shared 别名，emojis.json 与 EMOJI_CATEGORIES 手动同步（capoo 扩展名不统一，必查表）
- **小程序页面边距** — 左右留白统一走根容器 Uno 工具类（列表/聚合页与留言页 `px-24rpx`，文章详情 40rpx）；页面内顶层 section 不自带左右 padding
- **mini 端 HMAC 签名是防滥用非强认证** — /api/mini/* 密钥可被反编译提取是有意取舍（勿报高危）；生产未配 MINI_API_SECRET 时 fail-closed 401，dev 跳过；nonce 防重放是单实例内存，多副本需迁 Redis
- **样式统一 UnoCSS，不写 `<style>`** — token 只在 `App.vue` 的 `page {}` 定义，暗色用 `.theme-dark` 根节点 class 覆盖（由 `utils/theme.ts` 监听 `onThemeChange` 切换，勿用 `@media (prefers-color-scheme)`）+ `uno.config.ts` 根级 `theme` 映射；页面/组件全部用工具类与 shortcut，动态类名必须进 safelist；可点 `view` 用 `hover-class` 单个自定义类名（小程序 `:active` 不生效）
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

## 小程序页面边距

页面留白统一由各页面根容器承担：列表/聚合页根容器为 `box-border w-full max-w-750px mx-auto min-h-screen bg-bg px-24rpx ...`；页面内顶层 section 不自带左右 padding，也不各自写上下 margin/padding，纵向间距与空态布局统一由根容器的 `space-y-*` 控制；只有卡片/条目内部与文本按钮等真正需要内边距的元素保留 padding。

阅读类页面保留 40rpx 体系：文章详情 `content/detail.vue` 根容器用 `px-40rpx pt-40rpx pb-64rpx`（图片版式详情用 `px-40rpx pb-64rpx` 去掉顶部 padding）；留言页 `messages/index.vue` 与列表/聚合页一致用 `px-24rpx pt-40rpx pb-64rpx`。所有页面底部留白统一 64rpx（与首页一致）；列表到底「两条横线」的结束标记上方间距统一 `!mt-56rpx`、下方靠根容器 `pb-64rpx`。图片版式详情页头部 `.photo-hero`（Uno 自定义规则 `photo-hero`）用负 margin 与 `calc(100% + 80rpx)` 抵消页面左右 padding 保持满屏宽。共享评论区 `comment-section` 自身无水平 padding、由页面根容器提供边距。

有展示型标题块（`text-display` + 下划线）的页面标题统一 `mb-35rpx`；标题后的内容包一层 `<view class="space-y-*">` 承载原根容器的纵向间距，避免根容器 `space-y` 的 margin-top 覆盖标题间距。

小程序端 presetApplet 的 `space-y-*` 只生成 `betweenElements` 白名单内的相邻标签选择器（默认仅 `view/button/text/image`）；`mini/uno.config.ts` 已将直接作为根容器子元素的 `input/textarea/scroll-view/swiper/live-photo/comment-section/comment-form/skeleton` 补入，新增此类直接子元素标签或自定义组件时须同步维护。**但 mp-weixin 真机（打包后）自定义组件标签本身不命中该相邻选择器**——`view + comment-section`、`view + comment-form` 等间距会失效（H5 与开发时看不出），依赖间距时把自定义组件包一层 `<view>`（如评论区标题与表单、页面根容器与 comment-section）。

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

## 设计 token 与 UnoCSS

mini 端设计 token 统一定义在 `mini/src/App.vue` 的 `page {}`（`--r-sm/md/lg/pill`、`--fs-xs~display`、`--line`、`--border`、`--ink`、`--ink-2`、`--muted`、`--brand`、`--brand-2`、`--brand-soft`、`--danger`、`--code-*`、`--tok-*`），暗色在 `.theme-dark` 块里覆盖（由 `utils/theme.ts` 的 `useThemeClass()` 绑到每个页面根节点，监听 `uni.onThemeChange` 并回前台刷新）；`uno.config.ts` 根级 `theme` 把它们映射为 `text-ink-2`、`bg-line`、`border-border`、`text-brand-2`、`bg-brand-soft`、`text-xs~display` 等工具类。卡片、代码块等容器不设独立底色（浅色下与页面底同为 --bg，暗色下才会出现色差），统一靠 `--border` 与页面底 `--bg` 一层分隔。页面与组件不写 `<style>`，全部用 UnoCSS 工具类/自定义规则/shortcut；`uni.scss` 仅作 uni-app 变量入口空文件。视觉基线对齐 antd 默认（纯白页底、卡片靠 `--border` 浅色边框分隔、无投影、主色 `#1677ff`），改 token 前先确认仍与该基线一致。

**Why:** 小程序 `view` 不响应 `:active`，按压反馈只能靠 `hover-class`；暗色模式也只跟随 CSS 变量，硬编码色不会切。presetUni 的 `uno` 选项不透传 `theme`，必须放根级。
**How to apply:**
- 可点击 `view` 用 `hover-class` 传**单个自定义类名**（Uno rules 定义）+ `:hover-stay-time="80"`；`<text>` 不支持 hover-class。按压反馈不用缩放：有边框的卡片/控件换 `press-border-brand`（主色填充控件用 `press-border-brand-2`）配 `trans-border`；原本无边框的可点击元素加 `border-1rpx border-solid border-transparent` 使边框按压变色生效；纯文字按钮可用 `press-dim-60`。
- 小程序 applet 端 preflight 无 `box-sizing`/边框重置：需要盒模型控制加 `box-border`，完整边框用 `border-1rpx border-solid border-<color>`，单边分隔线用 `hairline-b/t/r` 规则。
- 动态拼接类名（`tok--${type}`、`callout--${variant}`、`tag--*`、`span.cls`）必须定义为 shortcut 并加入 `safelist`；避免同时写互相冲突的静态工具类与动态类（颜色/透明度/边距等交给唯一动态类）。
- 条件分隔线等用 `:class="cond ? 'hairline-b' : ''"`，不要依赖 nth-child/last-child（骨架屏等循环场景同理）。
- 规则不支持嵌套 `&::after`（会输出 `[object Object]`），内嵌圆点等改用子 `view` 或在 `preflights` 写全局类（如 `.btn-reset::after`）。
- 语义类名勿用 `md-` 前缀：小程序端 presetUni 会把 `md-` 当响应式断点变体，生成的规则落进 `@media (min-width:768px)` 且 shortcut 不生效；Markdown 相关类统一 `mk-` 前缀。
- `wd-icon`/`wd-img` 是 virtualHost 组件，尺寸/颜色/圆角通过 `custom-class` 传入；wot `wd-button` 与 Uno 冲突，按钮用 `<view>` 加 `hover-class`。
- `wd-popup` 默认 `zIndex=10`，页面内 `z-20` 等 fixed 浮层会盖住弹层与遮罩，用 wd-popup 时显式传更高的 `:z-index`。
- `live-photo` 根节点不设宽高（仅 `relative block overflow-hidden bg-line`），尺寸由调用方类提供（`photo-hero`、`w-full h-full`、`w-full h-320rpx ...`、`md-image w-full ...`），避免同等特异度工具类冲突破坏满屏布局。
- 图标用 Remix Icon 全量（`src/styles/remixicon-full.css`，base64 内联，由 `scripts/subset-font.py --full` 生成；源字体在 `scripts/icon/` 不进包），新图标直接可用；裁剪时改 `ICONS` 跑子集模式并换回 `remixicon-subset.css`。
- UnoCSS 校验用 `bun run mini:unocss-lint`（`mini/scripts/unocss-lint.ts`，对应主站 `tailwindcss:lint`）：检查禁止 `<style>`、生成器/safelist/shortcut 可解析、模板类名有效且无 `md-` 前缀、无条件类名列表的属性冲突与重复类名。
- **暗色模式不能靠 WXSS `@media (prefers-color-scheme: dark)` 实时切换**——微信真机切换系统主题后媒体查询不会重绘，需刷新页面才生效。现由 `utils/theme.ts` 读取 `uni.getAppBaseInfo().theme`、监听 `uni.onThemeChange`（App `onShow` 再刷新），通过根节点 `themeClass`（`theme-dark`）切换 token；页面根节点必须绑定 `:class="themeClass"`，否则该页不跟随切换。`theme.json` 负责导航栏/tabBar 原生配置，`pages.json` 的 `darkmode`/`themeLocation` 负责小程序端，H5 端 chrome 靠 `manifest.json` 的 `h5.darkmode`。

## 分享、海报与本地阅读数据

- **转发**：`onShareAppMessage` / `onShareTimeline` 必须在页面 `<script setup>` 顶层注册（不能放进 `onLoad` 或异步函数），默认值统一走 `utils/share.ts`；`pages.json` 每个页面显式设 `enableShareAppMessage` 与 `enableShareTimeline`，缺省不会生效。原生转发按钮 `<button open-type="share">` 仅微信小程序可用，用编译期 `canNativeShare` 标记控制。
- **海报 canvas**：旧版 `uni.createCanvasContext` 的 canvas 用 `poster-canvas` 规则移到屏外；编译器给原生 `<canvas>` 自动加的 `wx:if="{{r0}}"` 是正常产物，不要删。`drawImage` 只用 5 参形式（9 参裁剪语义 H5 与微信端不一致）；封面按 `aspect-fill` 越界绘制，再用正文白底盖掉超出封面高度的部分。`/api/mini/qrcode` 返回 data URL，非 H5 由 `writeBase64Image()` 写到 `USER_DATA_PATH` 后 canvas 才能绘制；未配置微信凭据时接口返回 `available:false`，海报改用站点地址占位。
- **本地收藏/历史**：存储键 `mini_reading_favorites` / `mini_reading_history` / `mini_reading_positions`（上限 200/100/200），逻辑集中在 `utils/reading.ts`；`recordHistory` 置顶并保留已有 `scrollTop/progress`，`saveReadingPosition` 同时回写历史。详情页用 `onPageScroll` 节流 400ms，`onHide`/`onUnload` 强制落盘；从历史进入带 `resume=1` 恢复位置。
- **关于页接口化**：站点名/作者/地址/邮箱/描述来自 `/api/mini/about`，版本号取客户端 `package.json`；版权年份与作者由客户端按当前年份和接口 `author` 计算。
- **归档/更新日志分页**：接口返回 `{ groups, total?, more }`，每页按月份分组；`onReachBottom` 追加下一页，`mergeGroups` 按分组标题合并跨页的同月数据。

- **评论分页**：`/api/mini/comments` 按根评论分页（每页 10 条），子回复随所属根评论整组返回，`total` 为全部评论数（含子评论）、`more` 表示是否还有下一页；页面注册 `onReachBottom` 调用 `comment-section` 通过 `defineExpose` 暴露的 `loadMore()`（详情页与留言页都需接）。
- **图片保存**：文章内图片与封面统一走 `utils/image.ts` 的 `previewImageWithSave()`，点击弹操作菜单（预览大图 / 保存图片）；保存前用 `uni.getImageInfo` 取本地临时文件再 `uni.saveImageToPhotosAlbum`，实况封面先剥掉 `#live`，H5 无相册能力时退化为预览并提示长按保存。文章里的 `live-photo` 组件自身也接这套，因此瀑布流/轮播/正文里的实况封面都能保存。
