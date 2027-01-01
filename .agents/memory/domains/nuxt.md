---
name: domain-nuxt
description: 双 bundle 单例、hydration mismatch、页面过渡与动态路由、自动导入盲区、cn/字体等前端通用坑
metadata:
  type: project
---

# Nuxt 运行时：SSR / 水合 / 路由过渡 / 自动导入 / 样式

> 何时读：改 `app/pages`、`app/components`、`app/composables`、`nuxt.config.ts`、全局样式与字体前。

## 本域索引

- **Nuxt SSR/API 双 bundle 单例坑** — server util 的模块级单例被 app/nitro 两 bundle 各内联一份 ⇒ memory session 互不可见（/admin 进页 302 跳登录又自动回）；修复 = 单例挂 globalThis；file/database 走共享存储不受影响
- **hydration 首帧不一致：SSR/CSR 首帧渲染分支必须一致** — [slug] 的 watch({immediate:true}) 在客户端 setup 同步置 pending ⇒ 首帧 comment↔div mismatch；修复 = watch 去 immediate + onMounted 触发；排查要 dev 模式 + CDP 抓 console
- **滚动监听首帧须延后到 onMounted** — 读 window.scrollY 写状态的 composable，首次同步执行必须放 onMounted（水合后）；setup 同步赋值在 scroll restoration 下触发 hydration class mismatch
- **动态路由切参数过渡 + apiSlug 不 watch** — [slug].vue 顶层 await useFetch ⇒ 每次导航重挂载；勿加 :key；重挂载页里响应 route.params 的 watch 都该删（apiSlug 只 ref(slug.value) 初始化），否则 refetch 清空 data 把孤立图标居中到屏幕中央
- **前台页面过渡（最终实现）** — 普通模式：router.beforeEach 起像素瓦片 cover 并挂起导航等盖满（旧页不淡出、直接被像素盖住；新页在覆盖下挂载，reveal 前等主线程安静）；减少动效模式：无瓦片，旧页淡出→新页淡入（beforeEach 挂 fadeDuration）；page:start no-op；useFadeOutOnNavigate 仅维持异步 setup 不再延时
- **滚动渐入+SVG图表两坑** — ① 滚动渐入必须配 animationend 移除 .ready，否则播完整页透明；② 图表别用 SVG 动态绑 x/y/height（hydration 走只读 setter 报错 ⇒ 整页空白），改 div+CSS
- **SFC onMounted 裸 await 编译坑** — SFC 的 onMounted(async) 体内裸 await 会让 nuxt build 报 Unexpected reserved word 'await'；用 async IIFE / async 回调包裹
- **`#imports` 是 Nuxt 内部 alias 不应直接 import** — composables 由 .nuxt/types/imports.d.ts 声明成全局 const ⇒ 源码直接当全局用、不写 import；`import from '#imports'` 在 root tsconfig 模式下 TS2307；兜底 declare module '#imports' 放 shared/*.d.ts
- **死代码扫描:Nuxt 自动导入前缀盲区** — 组件可能被自动导入的目录前缀/`Lazy` 前缀引用（`<AdminTravelCoordinatePicker>`、`<LazyContextMenu>`），只看无前缀名会误判活组件为死；eslint 抓不到，用全局 grep 或 knip
- **前台动态路由 not-found 须 404** — category/tag/content 页 useFetch 收 404 只设 error ref ⇒ SSR 返 200 soft-404；须在 server 端 setResponseStatus(404)，seoMeta 早返也要给 title
- **cn 是纯 clsx 无 tailwind-merge** — cn 只拼不去重（`cn('flex','block')` 并存，靠 Tailwind 源序决胜）；要压调用方透传的类用 scoped CSS 或直接改传入串；Vue Boolean prop 缺省 false 非 undefined
- **代码字体 family 名须对齐 @font-face** — @font-face 注册名是无空格 JetBrainsMono；写成 'JetBrains Mono' 会拆成两 token 匹配不上 ⇒ 代码块非等宽 + 图标豆腐块；改 main.css --font-mono 一处全局生效
- **组件自动导入名 = 目录前缀 + 文件名（去重只发生在文件名以目录名开头时）** — `components/home/X.vue` → `<HomeX>`；`components/home/ShaderField.vue` → `<HomeShaderField>`（**不是** `<ShaderField>`）⇒ 写错名字会静默变成未知元素 + hydration mismatch
- **ogl 的 Renderer 自建 canvas 但不挂 DOM** — `new Renderer()` 内部 `document.createElement('canvas')` 拿 context 后**不 appendChild**；必须自己 `container.appendChild(renderer.gl.canvas)`，否则画面全白且查不到 canvas 元素
- **v-scroll-reveal 修饰符名编译器不 camelize** — `.no-transform` 编译成 `{"no-transform":true}`（带连字符），指令读 `modifiers.noTransform` 恒为 undefined ⇒ 该修饰符曾从未生效；两种键都要认（`noTransform` + `"no-transform"`）。sticky 容器上用渐入必须配 `.no-transform`（transform 会破坏 sticky 定位）
- **首页渐入粒度 = 一个 section 一个渐入** — 分类章节例外：每个分类块单独渐入。HomeSection 的 `reveal` prop 切换「壳整体渐入」↔「仅章节头渐入、内容各自渐入」（内部用指令的 `disabled` 选项关掉壳的渐入）；内容槽里不要再加渐入，否则一层内容多段位移
- **首页「最近写的」画廊是 sticky 纵滚驱动横向轨道（HomeGalleryTrack）** — 300vh + sticky，scrollY 进度→track translateX（宽屏线性、窄屏阶梯吸附 + 停下补位 tween/偏移衰减，不劫持页面纵滚）；横向 wheel 只挂卡片裁切视口 viewportRef 且仅精细指针设备注册，把 deltaX/Shift+滚轮折算 scrollBy 复用同一管线；卡片不做 rotateY/3D，别加回
- **Hero 指针跟随只在精细指针设备开** — useHeroMotion 的 pointermove 监听以 `(hover:hover) and (pointer:fine)` + 非 reduced-motion 为门槛，触屏不写 `--pointer-nx/--py`；滚动进度 `--p` 不受影响
- **全站动效降级走 reduced-motion.css** — `app/assets/css/reduced-motion.css` 是唯一的降级层（main.css 里 @import），覆盖四套渐入机制：`[data-scroll-reveal]` 指令、`.fade-in-element`/`.entry-fade-element`（分类/标签页）、文章页 `.animate-fade-in`/`.article-body`/`.related-contents-section`/`.comment-section`/`.meta-license-box`、about 页 `.ready`/`.fadeIn`。降级 = 内容直接可见（opacity:1、transform:none、transition:none），用 `!important` 压平 Tailwind 工具类与页面 scoped 样式
- **新增入场动效必须同步降级** — 在 reduced-motion.css 里加对应选择器；JS 侧用 `prefersReducedMotion()`（app/composables/useReducedMotion.ts，**用 typeof window 判定、不是 import.meta.client**——后者是 Vite 编译期常量、bun:test 里恒 undefined，测试无法覆盖）短路。v-scroll-reveal 指令在降级时直接标 `data-revealed`、不进 IntersectionObserver
- **scoped CSS 里 `:global(A) B` 会丢掉 B** — Vue 编译成 `A`（后代选择器消失）⇒ 声明落到错误元素上（`:global(html.x) .y` 变成 `html.x`，实测把整页 `display:none`）。要作用于后代必须写 `:global(A B)`（整段包进同一个 `:global()`）
- **html 被 `display:none` 会毒化几何缓存** — 整页隐藏 ⇒ body 高度塌成 0（实测 9102→0）⇒ 组件 `onMounted` 量到 0 高度并缓存 ⇒ 视差/横向滚动等几何驱动的动画此后永久失效（须 resize 才重算），且无任何报错。锁滚用的 `html,body { overflow:hidden }` 本身不塌陷，塌陷只来自 display:none
- **改动 SSR head link 的属性会让 Unhead 水合重复插入** — Unhead 按 dedupeKey（link 为 rel+href）认领 SSR 标签：首屏脚本改写 rel/media（如 preload→stylesheet）后水合对不上 ⇒ 再插一份；认领后 trackCtx 还会把改过的属性写回 SSR 值。别直接改 Unhead 管理的属性，preload 的 onload 里另建 stylesheet link 插入

## nuxt.config 拆分结构与加载约束

- 子配置类型注解写 `NuxtConfig["icon"]` 等，类型从 `@nuxt/schema` 导入；`nuxt` 包本身不导出 `NuxtConfig`。
## Nuxt SSR/API 双 bundle 单例坑

把 sessionStoreType 设为 memory 时（默认是 file），每次整页进入 /admin 先 302 跳 /login?to=/admin，login 页 verify 又 valid 自动跳回；dev 无此问题，与容器重启无关。

**Why:** Nuxt 会把同时被 app 层（页面中间件）与 nitro 层（API handler）引用的 server util 分别内联进 **app bundle** 和 **nitro bundle**。`server/utils/session-store.ts` 的模块级单例 `currentStore`（getSessionStore 缓存）因此存在**两份独立实例**。memory store 是纯内存单例 → 登录（API）写进 nitro 那份，SSR 中间件（app 份）读不到 → 302；login 页 verify（API）读得到 → 自动跳回。file/database store 走文件系统/MySQL 天然跨 bundle 共享，故**只有 memory 受影响**。init-db.sql 与 `DEFAULT_SESSION_STORE_TYPE` 默认都是 file；只有手动改成 memory 才会中招。

**How to apply:**
- 排查：curl 登录拿 cookie 后对比 `curl -i /admin`（302）与 `curl /api/auth/verify`（valid）即暴露；302 响应无 Set-Cookie 删除头 = store.get 返回 null（非 authCode 分支）
- 修复范式：进程内共享单例挂 `globalThis`（`globalStore.__imqiSessionStore`），node-server preset 单进程跨模块图共享；多进程 cluster 时 globalThis 仍不共享，需 file/database
- 写 Nuxt server util 若含模块级可变状态且可能被 app+nitro 同时引用，一律 globalThis 或共享存储，别用模块级 `let`
- 相关：`domains/security.md` 的「auth 会话层安全不变式」

## hydration 首帧不一致：SSR/CSR 首帧渲染分支必须一致

### 症状
- dev console：`[Vue warn]: Hydration node mismatch: - rendered on server: #comment - expected on client: div`，组件栈锚点 `<[slug] ...>`（文章详情页 `app/pages/content/[category]/[slug].vue`）。
- **生产 prod 构建只报一句** `console.error Hydration completed but contains mismatches.`，per-node 详情被 tree-shake 掉 ⇒ 线上只能看到总览，看不出是哪块。

### 成因模型（仍是最常见的模式）
「SSR 被 `import.meta.client` 守卫挡回（分支 A）+ 客户端 setup 同步切到分支 B（watch `immediate: true`）」⇒ 首帧 SSR/CSR 渲染的是不同节点 → node mismatch。
文章页曾因此在 related-contents 区报 `comment↔div`（旧实现是 `watch(() => content.value?.cid, ..., { immediate: true })` + `import.meta.client` 守卫）。**当前代码已改为 `useFetch` 拿到 `pending`**（SSR 阶段会 await，pending 值 SSR/CSR 首帧一致）⇒ 该处问题已消除。

⇒ **通用不变式**：SSR 阶段要么 `await` 该数据（让两侧都渲染同一分支），要么让守卫在两侧结果一致；**不要让客户端 setup 同步把渲染分支切掉**。`watch` + `immediate` + `import.meta.client` 守卫 = 首帧不一致的高发点，审计 SSR/CSR 首帧条件时优先盯这类。

### 排查方法
- **要揪出具体 mismatch 节点必须跑 dev**（dev 打印每个节点的 SSR/CSR 值 + 组件栈）；prod 抓不到细节。
- 无 chrome-devtools MCP 时可用系统 Chrome + node 脚本走 CDP（Node≥21 原生 `WebSocket`）：`--remote-debugging-port` + `Runtime.enable` + 监听 `Runtime.consoleAPICalled`。
- 定位回归：`git show <commit> -- <file>`，看近期是否新增「`import.meta.client` 守卫」「`immediate: true` 的 watch」这类让 SSR/CSR 首帧条件分叉的改动。
- 验证：`bunx eslint <file>` + `bunx nuxi typecheck`（根跑，见 [[post-change-lint-chain]]）。

### 注意
- 文章页二维码/小程序码区**不是**这类 mismatch 的根因（该区 SSR/CSR 都按 `hoverQr=null`/`mobileQr 恒 true` 渲染，首帧一致）——怀疑方向别只看最近改的组件，要对照 dev 报的具体 stack。

相关：`domains/nuxt.md` 的「动态路由切参数过渡 + apiSlug 不 watch」

## 滚动监听首帧须延后到 onMounted

读 `window.scrollY` 并据此写响应式状态（如 `isScrolled`、滚动进度、hero 缩放）的滚动监听，其**首次同步执行**必须放在 `onMounted`（水合后），不能在 `setup` / composable 注册阶段同步执行。

**Why:** SSR 渲染时 `window` 不存在，这类状态恒为初始值（如 `isScrolled=false`）。若 composable 在 `setup` 阶段同步读 `window.scrollY` 并赋值，浏览器 scroll restoration 时首帧 `scrollY>0`，客户端首帧就渲染出 `isScrolled=true` 的 class（如 `bg-white/75 …`），与服务端渲染的初始变体不一致 → `Hydration class mismatch`。`onMounted` 在水合完成后才跑，赋值变成水合后的响应式更新，不构成不一致。

**How to apply:** 封装共享 scroll 调度 composable（如 [[useScrollRaf]] / index.vue 的 rAF tick）时，`addEventListener` 与订阅者注册可在 setup 同步做（不执行回调），但**首次回调**包进 `onMounted(() => cb(window.scrollY, innerHeight))`。`index.vue` 原代码已是此模式（`handleScroll()` 在 onMounted 里），迁移时勿破坏时机。等价于「客户端首帧用 ref 初始值与服务端对齐」的通用原则。

## 动态路由切参数过渡 + apiSlug 不 watch

**`pages/category/[slug].vue` / `tag/[slug].vue` 切 `/category/A → /category/B` 是重挂载，不是 Vue Router 复用。** 原因：该页 setup 顶层有 `await useFetch(...)` → 异步 setup → `<NuxtPage>` 的 **Suspense 每次导航都重挂载该异步页**（重跑 setup + await）。证据：`onMounted` 每次切换都触发、旧 `.articles-grid` 元素 `isConnected=false`（被移除而非 patch）；`onBeforeRouteUpdate` 因此**不触发**（每次是新实例）。

**渐出/渐入机制（重挂载下）**：`router.beforeEach` 启动渐出（`mainOpacity=0`）→ 旧页被 Suspense 挂住、随 opacity 渐出 → 新页 `await useFetch` resolve → Suspense 换上新页 → `page:finish` 补满剩余时长 → `mainOpacity 0→1` 渐入（内容切换发生在 opacity≈0 处）。

**❌ 勿加 `<NuxtPage :key>` / `definePageMeta({key})`**：会破坏 Suspense 边界，旧页不再被挂住 → 无渐出。保持无 key。

**Option A 那套（pageDataReady provide/inject + viewData/stableData + onBeforeRouteUpdate/Leave）是冗余死代码**：因重挂载，`onBeforeRouteUpdate` 不触发 → `pageDataReady` 恒 true；`viewData` 在重挂载下就等于 `data`。未来若确认无复用路径可清掉，**勿据此再建类似等数据信号**。

### apiSlug 必须「只初始化、不 watch」

`category/[slug].vue` / `tag/[slug].vue` 里 `slug = computed(() => route.params.slug)`，useFetch 的 URL getter 读 `apiSlug`。

**陷阱**：Nuxt useFetch **自动追踪 URL getter 里读到的响应式依赖**。SPA 从列表页 `/category/note` → 文章页 `/content/note/1012` 时 `route.params.slug` 变成文章 slug，而**旧列表页组件在页面过渡卸载前仍存活** → useFetch 自动用文章 slug 重请求 `/api/category/1012/contents` → 后端找不到 type=category 的 meta → **404 噪音**（线上表现：`GET /api/category/1018/contents 404`）。标签页同理。

**修法**：`apiSlug` 改为**只 `ref(slug.value)` 初始化、删 `watch(slug)`**，并删 `watch(() => route.params.slug)`（原「切分类重触发动画」在重挂载下靠新实例 `onMounted→triggerEntryFadeIn`，无需旧实例响应）；useFetch 的 `watch:[page, apiSlug]` 可保留（apiSlug 永不变，等价 `[page]`）。

**旧 watch 在重挂载下是死代码且有害**：导航瞬间旧实例仍被 Suspense 挂住，watch 同步 apiSlug → useFetch 重请求 → **data 被清空** → `contents=[]` → `articles-grid`（`v-if contents.length>0 && !showSkeleton`）与分页被**移除（不占位）** → 根容器 `flex flex-col justify-center items-center` 把孤立的 `<header>`（含 `ri:menu-line`/`ri:hashtag` 图标）瞬间**居中到屏幕中央**，恰逢渐出 → 用户看到居中的 menu 图标淡出。`watch(route.params.slug)` 里 `page.value=1` 同样触发重请求，一并删。

**结论：重挂载页里任何「同实例响应 route.params 变化」的 watch 都该删，新实例 onMounted 自会处理。**

### 排查 SPA 导航类问题的方法

用 `document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push('/category/x')` 触发**真 SPA 导航**（`history.pushState + dispatchEvent(popstate)` **不可靠**——Vue Router 不响应，只换 URL 不换组件）；再用 8ms `setInterval` 采样 `#main` opacity / root.children / header rect。

### 文章列表「瞬间下跳」

每次重挂载，新实例 `hasPlayedEntryFade=false` → `onMounted→triggerEntryFadeIn` 重放 `translate-y-8→translate-y-0` 的 0.6s 上滑（`.fade-in-element,.entry-fade-element { transition: opacity .6s, transform .6s }` + `.translate-y-8{transform:translateY(2rem)}`）= 用户看到的下偏再滑回。

**当前状态：`hasPlayedEntryFade` 是实例级**（`category/[slug].vue`、`tag/[slug].vue` 各有一份 `ref(false)`），每次导航重挂载重置 ⇒ 切分类**仍会重播**上滑。「仅首播 + 后续原位」方案**未落地**（`useCategoryEntrySlide` / `revealFadeElementsInPlace` 在代码里不存在）。要去掉重播的改法：

- 模块级 `let entrySlidePlayedInSession = false`（模块只求值一次 → 跨重挂载留存，整页刷新才重置；仅客户端生命周期读写，无 SSR 泄漏）。
- `triggerEntryFadeIn`：`nextTick(() => { if (entrySlidePlayedInSession) revealFadeElementsInPlace(); else { entrySlidePlayedInSession = true; hideFadeElements(true); triggerFadeIn(true); } })` —— 首次播上滑，之后 SPA 到达走 `revealFadeElementsInPlace`（给元素加 `style.transition='none'` + 直接置 opacity-100/translate-y-0，下一帧 rAF 清掉 inline transition）→ 无 transform 动画 → 无下跳，外观渐入交给 `#main` opacity。
- **ClientOnly 时序坑**：内容包在 `<ClientOnly>` 内，SSR 水合后插槽要等下一帧才渲染进 DOM ⇒ `triggerEntryFadeIn` 必须包 `nextTick` 再查 `.fade-in-element`，否则首屏查不到 → 早返回 → 文章列表卡在 opacity-0 不显现。

相关：`domains/nuxt.md` 的「前台页面过渡（最终实现）」、`domains/nuxt.md` 的「前台动态路由 not-found 须 404」、`domains/nuxt.md` 的「hydration 首帧不一致：SSR/CSR 首帧渲染分支必须一致」

## 前台页面过渡（最终实现）

`app/app.vue` + `PageTiles.vue` + `usePageTransitionState.ts` + `instantReveal.ts`。配置：`siteConfig.pages.transition.fadeDuration`（当前 150ms，只用于减少动效模式的淡出/淡入）。

### 两种模式

- **普通模式（像素瓦片）**：`router.beforeEach` 起 `cover` 并 **return Promise 挂起导航**，等 `waitForTilesCovered()`（上限 1500ms）——旧页 DOM 保持可见到瓦片盖满，**旧页不淡出、直接被像素覆盖**。放行后新页在覆盖下挂载，`page:finish` → `finishPageTransition` → `revealTileTransition()` 等主线程安静（`scheduleRevealWhenCalm`：120ms 内无 longtask、rAF 间隔正常，上限 700ms）再放行 `reveal`。
- **减少动效模式（`prefers-reduced-motion`）**：不起瓦片（`startTileTransition` 直接 return）；beforeEach 置 `mainOpacity=0` 并挂起导航 fadeDuration（旧页淡出），放行后新页挂载、`page:finish` 补足剩余时长置 `mainOpacity=1`（新页淡入）。

### 关键规则

- 只在前台↔前台导航且路径变化时触发（`isFrontendPath` 判定 to/from；前后台互切、hash/query-only 不触发）。
- `afterEach` 忽略 `NavigationFailureType.duplicated`（16，同一路径重复点击），并用 per-navigation token（`navTokens` WeakMap）判失败是否仍是最近一次过渡才 `cancelFadeOut()`。
- `page:start` 是 no-op；不要把 `transitionStartTime` 重置挪进它。
- 转场期间（`pageTransitionActive`）`<div class="reveal-instant">` 挂在布局根上：视口内 `v-scroll-reveal` 元素与各页自管渐入（about/category/tag/content）**直接落终态、不播渐入**；视口外仍交给 IntersectionObserver。首屏遮罩结束用 `instantRevealInViewport()` 同样处理。
- **像素瓦片渲染在 Worker + OffscreenCanvas**（`pageTilesWorker.ts`，`transferControlToOffscreen`；不支持时回退主线程绘制）：主线程挂载新页的长任务挤不掉瓦片帧。Worker 挂掉会重建 canvas 走主线程兜底。
- `useFadeOutOnNavigate()`（9 页顶层 await）现在**恒立即 resolve**，只为维持异步 setup 形态；不要再依赖它做时长挂起。
- 页脚 `pageLoading` 指示器必须常驻 DOM 切 opacity——`v-if` + `<Transition>` 离场会触发 Vue `forceReflow`（读 `body.offsetHeight`）整页同步布局，早年在 reveal 帧上卡顿。
- 验证：MutationObserver 采样 `#main` opacity + `.page-tiles` 的 `__vueParentComponent.props.phase`；`emulateMedia({reducedMotion:'reduce'})` 验证淡出淡入分支。

### 位移已移除

`mainTranslateY` / `NO_TRANSLATE_PATHS` 的位移过渡已删除（曾是 transform 包含块冲突的根源），稳态 main 无 transform。

相关：`domains/nuxt.md` 的「动态路由切参数过渡 + apiSlug 不 watch」、[[single-user-site-invariant]]

## 滚动渐入+SVG图表两坑

做带滚动渐入 + 图表的页面踩的两个坑，症状都是"整页空白/透明"且不报 error、排查反直觉：

**1. 滚动渐入 `.ready{opacity:0}` + `.fadeIn{animation;animation-fill-mode:backwards}` 模式（抄 about.vue）必须配 animationend 移除 .ready：**
```js
el.classList.add("fadeIn");
el.addEventListener("animationend", () => el.classList.remove("ready"), { once: true });
```
原因：`backwards` 只在动画开始前应用 0% 帧，播完后**不保持 100% 终态**，元素回到 `.ready{opacity:0}` 又变透明 → 整页内容不可见。移除 .ready 后该 opacity 规则不再生效，才稳定可见。reduced-motion 分支 `.ready{opacity:1}` 兜底（animation:none 不触发 animationend 也能可见）。

**2. 图表别用 SVG `<rect>`/`<text>` 动态绑 `:x`/`:y`/`:width`/`:height`：**
Vue hydration 时对这些属性走 DOM property 路径（`el.x = value`），而 SVGRectElement.x/y/width/height 是只读 getter、无 setter → 报 `Cannot set property x of #<SVGRectElement> which has only a getter`，刷屏数十条 warn + 中断 onMounted → observer 没建立 → .ready 永久 opacity:0 整页空白（症状"界面不显示"，但 SSR HTML 其实在、标题/SEO 正常）。
解法：柱状图/进度条改用 `<div>` + CSS（`height:%` 或 `width:var(--p)`），about.vue 的 MBTI 进度条即此范式；SVG 只用于静态属性。

**Why:** 两个坑都不抛 error（SVG 是 warn，动画坑完全静默），症状却都是"开 F12 看到一片空白"，容易误判为数据/路由问题。
**How to apply:** 新页面抄 about.vue 滚动渐入时务必带 animationend 回调移 ready；任何数据驱动图表首选 div+CSS，慎用 SVG 几何属性动态绑定。

## SFC onMounted 裸 await 编译坑

在 `app/pages/content/[category]/[slug].vue` 这类 SFC 里，即便 `onMounted(async () => {...})`，**直接在 onMounted 体内写裸 `await`**（如 `const r = await fetch(...)`）会让 `nuxt build` 报错：`[vue/compiler-sfc] Unexpected reserved word 'await'`（来自 `?macro=true` 编译趟）。但 `repoWrappers.forEach(async wrapper => { await ... })` 这种把 await 关进 async 回调的写法却能过。

**Why:** Vue SFC 的 macro 提取趟对 onMounted 这层嵌套里的裸 await 识别有缺陷；await 必须落在"一眼可见的 async 函数体"内（async 箭头/async IIFE）。

**How to apply:** 在这类文件 onMounted 里做异步 DOM 重建时，要么 `arr.forEach(async w => {...})`（照搬 repo/music/waterfall 重建范式），要么用 `(async () => { try { const r = await fetch(...) } catch {} })()` IIFE 包住整段。不要直接在 onMounted 体写裸 await。

另：用 Write 新建 .vue 文件后务必 Grep 检查是否误写了 `</content>`/`</invoke>` 这类工具标签进文件（会让 `nuxt build` 报 `Invalid end tag`）。与 `domains/nuxt.md` 的「前台页面过渡（最终实现）」 无关，是构建期独立的坑。

## `#imports` 是 Nuxt 内部 alias 不应直接 import

`#imports` 是 Nuxt 内部 alias（指向 .nuxt/imports/ 目录），composables 由 `.nuxt/types/imports.d.ts` 通过 `declare global { const defineNuxtPlugin: ...; const useState: ...; }` 等暴露成**全局 const**。源码里**不应该**写 `import { defineNuxtPlugin } from "#imports"`，应该直接用全局符号（不写 import）。

**Why**: 源码直接 `import from "#imports"` 在 vue-tsc references 模式下会失败——根 `tsconfig.json` 没 `#imports` paths 定义，TS2307 `Cannot find module '#imports'` 误报。即便路径解析能 fallback，TS7006 `Parameter 'nuxtApp' implicitly has an 'any' type` 仍可能触发（defineNuxtPlugin 拿不到完整 NuxtApp 类型签名）。源码里只用全局 const 是 Nuxt 4 标准模式。`#imports` 只在 Nuxt 生成的代码（如 `.nuxt/pwa-icons-plugin.ts`）里用。

**How to apply**:
- Nuxt composable（`defineNuxtPlugin` / `useState` / `useNuxtApp` / `navigateTo` / `useFetch` 等）在源码里**不写 import**，直接当全局函数用
- `#imports` 仅用于 Nuxt 生成代码
- test 代码若需模拟 composable 行为，用 `#test/helpers/nitro-globals`（运行时桩）+ `test/helpers/test-globals.d.ts`（类型桩），不要 `import from "#imports"`
- 真要给 `#imports` 加 declare module 兜底（如 pwa-icons-plugin.ts 在 root tsconfig 模式下扫不到 paths），放 shared/*.d.ts 用 `declare module "#imports" { ... }` 作 fallback——paths 命中时不走 fallback，app 端类型不受影响（参照 `shared/pwa-icons-internal.d.ts`）

## 死代码扫描:Nuxt 自动导入前缀盲区

手动扫「未使用的 Vue 组件」时,**不能只看无前缀的 `<组件名>`**。Nuxt 自动导入会给组件加**目录前缀 + Lazy 前缀**:
- `components/admin/TravelCoordinatePicker.vue` → 必须用 **`<AdminTravelCoordinatePicker>`**
- `components/site/ActivityHeatmap.vue` → 必须用 **`<SiteActivityHeatmap>`**
- `components/ContextMenu.vue` → 被 **`<LazyContextMenu>`**(懒加载)用
- 任意 `components/<目录>/X.vue` → `<目录驼峰X>` 或 `<Lazy目录驼峰X>`

**Why**: 2026-08-27 我扫「未引用组件」时只 grep `<ContextMenu>`/`<ActivityHeatmap>`/`<TravelCoordinatePicker>`(无前缀),把 3 个活组件全误判为死;其中 ContextMenu 被误 `rm` 删除,靠 `git checkout` 恢复。用户坚持「复核」才揪出。eslint `no-unused-vars` 也抓不到(组件是自动导入,无 import 语句)。

**How to apply**: 扫组件死代码前,先弄清该组件所在目录是否参与前缀,或直接全局 grep 组件名(不限定标签格式),排除定义文件后仍有引用即视为活。确定性更高的做法用 `knip` 等专业工具。`.d.ts`/schemas 不走自动导入,无此坑;仅 Vue 组件有。

## 前台动态路由 not-found 须 404

前台 `category/[slug]`、`tag/[slug]`、`content/[category]/[slug]` 这些动态路由页,数据用 `useFetch` 拉,后端 API 对不存在资源已正确抛 404。但 `useFetch` 收到 404 只把 `error` ref 置位、`data` 留 null,**不会**让页面 setup 抛错;页面靠 `isNotFound = !pending && (!data || error)` 计算属性渲染内联 `<NotFound>` 组件——页面组件照常渲染成功,SSR 就返 **HTTP 200**,形成 soft-404(搜索引擎当有效页索引、GSC/死链工具看不到 404)。

**修法:** 在每页 `isNotFound` 计算属性之后加:
```ts
if (import.meta.server) {
  const event = useRequestEvent();
  if (isNotFound.value) setResponseStatus(event, 404);
}
```
保留友好内联 UI(分类/标签有具体文案),只把状态码改对。`useRequestEvent`/`setResponseStatus` 都是 Nuxt 自动导入,无需手写 import。2026-07-19 已修这 3 页。

**Why:** 这是 useFetch + 内联 NotFound 模式的固有缺口,任何新增动态路由页(如 travels/[id]、links 详情)若沿用此模式都会重蹈。
**How to apply:** 新增/审查前台动态路由页时,必查 not-found 分支是否设了 404 状态;curl 看 HTTP 状态而非只看 UI。

**附带坑(仅 content 页):** `seoMeta` computed 若在 `!content.value` 时 `return {}`,文档 `<title>` 会缺失(not-found 时整页无标题)。应 `return { title: pageTitle.value }`,pageTitle 由 watch 维护成"页面未找到 - 站名"。相关:[[public-api-explicit-field-whitelist]]。

## cn 是纯 clsx 无 tailwind-merge

本项目 `app/lib/utils.ts` 的 `cn(...inputs)` 实现是 `return clsx(inputs)`——**只拼接、不去重、不带 tailwind-merge**。与 shadcn-vue 默认（`twMerge(clsx(...))`）不同。

**后果**：`cn("flex ...", "block")` 输出串里 `flex` 和 `block` **并存**，谁生效取决于 Tailwind 生成 CSS 里的源序（`flex` 通常排在 `block` 后→`flex` 赢），**不是**类名字面顺序。所以"末尾追加一个 class 来覆盖前面的"这套思路在这里不成立。

**Why**: EmojiRichInput 后台透传 shadcn Textarea 的 `flex`，contenteditable 一旦 flex，`<br>` 沦为零尺寸 flex item 不换行→表情后 Enter 光标挂在表情右侧而非换行；本想 `cn(默认, props.class, "block")` 用 block 压 flex，但 clsx 不去重，flex 仍在。

**How to apply**:
- 要强制某个属性（display 等）压过调用方透传的 Tailwind 工具类：用 **scoped CSS**。Vue scoped 把 `.foo` 编译成 `.foo[data-v-x]`，特异性 (0,2,0) 压过单类 Tailwind `.flex` (0,1,0)。EmojiRichInput 的 `.rich-input { display:block }` 就是这么兜底的。
- 或者直接改调用方传入的 class 串（删掉冲突项），不要指望 cn 去重。
- 判断是否中招：`getComputedStyle(el).display` 与类名字面顺序不一致即可确认。
- 别给本仓库引入 tailwind-merge 只为这点（影响面大）；scoped CSS 更外科手术。

另：Vue 对**缺省的 Boolean prop** 解析为 `false`（非 `undefined`）。`defineProps<{ floating?: boolean }>()` 不传 floating 时值为 false；要"缺省即 true"必须 `withDefaults(defineProps<...>(), { floating: true })`。EmojiRichInput 的 floating 标签开关就踩了这个，前台不传 floating 被当 false→错进静态模式。

## 代码字体 family 名须对齐 @font-face

主站代码字体：`public/fonts/font.css` 的 @font-face 注册 `font-family: JetBrainsMono`（**无空格**），由 `nuxt.config.ts` 的 `<link href=publicCdnAsset("/fonts/font.css")>` 从 CDN 加载。分三片按 unicode-range 加载：ASCII(u+00??) / Symbols(u+0100-206f,2190-23ff，箭头/数学/Powerline) / Rest(u+0250-10ffff，含 Nerd Font 图标 PUA 字形 U+E000+)，三片均 weight 400。

**现象**：代码块不等宽 + Nerd Font 图标（终端/分支等 PUA 字形）显示成豆腐块。

**根因**：family 名是字符串精确匹配。@font-face 注册的是无空格 `JetBrainsMono`，引用处若写成 `"JetBrains Mono"`（带空格）→ 匹配不上 @font-face → 整条 mono 栈失效，回退到栈里下一个。更糟的是 `font-family: JetBrains Mono, monospace;`（**无引号带空格**）：CSS 解析为 `JetBrains` + `Mono` 两个独立 family token，直接落空到 monospace。

**Why**：差一个空格/引号，family 解析就 null，静默回退；表现是"字体没生效但也不报错"，难定位。

**How to apply**：
1. `--font-mono`（`app/assets/css/main.css` @theme）和各页面硬编码 font-family 都写无空格 `"JetBrainsMono"`，或直接 `var(--font-mono)` 统一。
2. 回退栈用**真等宽**：`ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`（先前栈误写 `ui-sans-serif, system-ui, sans-serif`，连等宽都不是，雪上加霜）。emoji 兜底放最后，不抢 PUA 图标字形。
3. **改 --font-mono 一处即全局生效**：Tailwind v4 preflight 给 `pre, code, kbd, samp` 设 `--theme(--default-mono-font-family, …)`，而 `--default-mono-font-family` 默认解析为项目 `--font-mono`。所以**前台代码块（含 Shiki 渲染的 `.shiki pre`、行内 code）也走 --font-mono，不是继承 body**——别去每个页面找 pre 字体，根源在 --font-mono。
4. mini 端独立：`mini/src/config/env.ts` 的 `codeFontFamily='JetBrainsMono'` + CDN `JetBrainsMono-Rest.woff2`，本来就对，别动。

## 卡片指针高亮跟随（pointer glow）的通用做法

`app/assets/css/pointer-glow.css` + `app/plugins/pointer-glow.client.ts`：
元素加 `data-glow` 属性即可获得「悬浮时整圈边框亮起、光斑跟随指针」的效果。

**How to apply:**
- 描边环用 `::after` + `padding:1px` + `mask-composite:exclude` 画在**宿主内侧**，
  所以宿主可以是 `overflow:hidden`（卡片本体就是）—— 不用额外包外壳，推广成本低
- 光斑（radial-gradient）而不是锥形渐变：指针附近最亮、向外渐隐，整圈边框都参与
- `rgb()` 的**斜杠 alpha 语法只接受空格分隔分量**（`rgb(37 99 235 / .6)`）；
  写成逗号分隔（`rgb(37, 99, 235 / .6)`）整条声明失效且不报错 —— 变量里存 RGB 时用空格分隔
- 指针位置由**一条全局委托的 pointermove**（按 `[data-glow]` 找最近祖先）写入 `--pointer-x/--pointer-y`，
  读 rect 前用 rAF 合并；做成 **plugin**（app/plugins/pointer-glow.client.ts）就不用每个使用处调一次
- 全站推广只需给卡片外层加 `data-glow`、小胶囊/图标钮加 `data-glow="pill"`，无需调 composable（全局委托插件自动写变量）
- 键盘可达的 glow 只能认 `:focus-visible` / `:has(:focus-visible)`，别用 `:focus-within`：鼠标点按钮/链接留下的焦点会让 glow 在指针移出后常驻（灯箱顶部按钮组最明显）
- **文字边缘光用 `data-glow-text`**（同一插件的委托选择器也认它）：宿主必须同时带 `data-text`，且 `data-text` 等于宿主**自身全部**可见文字——副本用 `inset:0` + 继承 `text-align` 定位，多段不同色的字（如首页 IM / QI1）要拆成多个 inline-block 宿主各自挂属性，合成一个宿主会把副本居中错位。`--glow-text-*` 默认值定义在 `:root`（不能定义在 `[data-glow-text]` 宿主上，否则宿主自身声明会压过祖先的覆盖，外层按区域调色/调粗细不生效）；只有描边环没有柔光填充层：`::before` 1px 常驻环 + `::after` 2px 环（`color:transparent` + `-webkit-text-stroke` 贴字形轮廓），后者径向 mask 跟随指针且末端归零 ⇒ 悬浮时指针附近 2px 高亮、远处 1px 细环；mask 绘制区只覆盖元素盒子，宿主 `line-height<1` 时 Q 等下伸笔画会被裁掉，所以 `::after` 用负 `inset` + 等量 `padding` 扩盒、`mask-origin: content-box` 保持指针百分比不变；悬浮时宿主 `color` 过渡为透明呈现空心，该规则只在 `hover:hover` + 非减少动效下生效（触屏 / reduced-motion 下 `::after` 被关闭，空心会让文字消失）；宿主若在 `pointer-events-none` 层里要单独放开指针事件
- **实色底元素用 `data-glow="solid"`（小胶囊 `"solid-pill"`）**：蓝底白字 / `bg-primary` 等深色面上默认蓝光不可见，该变体固定白光并把描边加粗到 2px（变量覆盖在 pointer-glow.css）。选中态（`aria-selected` / `aria-current="page"`）默认抑制 glow，但 `solid` 例外（`:not([data-glow^="solid"])`），所以分页当前页、搜索类型 tab、各筛选 chip 的选中态要用动态 `:data-glow="active ? 'solid-pill' : 'pill'"`，不要写死 `data-glow="pill"`；指向当前路由的普通卡片（NuxtLink 会自动加 `aria-current="page"`，如 sitemap 的「站点地图」自指链接）加 `data-glow-ignore-current` 跳过抑制
- 固定蓝光用 `data-glow="blue"` / `"blue-pill"`（深色模式不换白）：侧栏「选中项 solid-pill 白光、其余项 blue-pill」的成对用法（更新日志、我的订阅左侧）。宿主自带 `transition-[width]` 等非颜色过渡时，`[data-glow]{transition}` 会把它压掉，需在组件 scoped 样式里合并声明（OwnerStatusWidget 胶囊）；用 `before:` 伪元素做 hover 桥接的宿主（分类下拉面板）不能挂 glow
- 地图标记（TravelMap 用 HTML 字符串/元素生成）同样可用：蓝底聚合点与单点 `solid-pill`，头像/封面标记在包裹 div 上挂 `pill` + `data-glow-image`（封面 `invert`），包裹层要补 `border-radius:9999px` 让描边环跟随圆形
- 图片取色 glow：`data-glow-image` 跟随图片主色相；白底/灰阶插画（如站长头像）取色会落成灰白光色、在图片上压一层灰雾 ⇒ 圆形头像改用 `data-glow="blue"` + `data-glow-halo`（光层 z-index:0 压在图片下方并外扩，img 带 `relative z-10`，只在外圈亮起不遮图）；`data-glow-image="invert"` 取互补色（色相 +180°），用于封面这类光斑直接压在图上的宿主（单封面、CoverSwiper 幻灯片），避免与图片同色糊在一起。灰阶图取不到色相时按无彩像素平均亮度二分：偏白（≥0.85）用浅灰光、偏灰用白光（`neutralGlow`，纯函数有单测）；完全读不到像素（跨域 / 未加载）回落中性灰 `GLOW_FALLBACK`，插件在取色前先写兜底色防主题默认色闪一下；[data-glow-image] 描边统一 3px（pointer-glow.css，照片上 1px/2px 不显眼）；图片宿主的 <img> 要带 crossorigin=anonymous（本站图床），否则跨域画布污染取不到色；取色缓存键含取反标记，同一张图两种结果分开缓存
- **data-glow 宿主不要再加 `hover:border-*` / `hover:shadow-*`**：边框环与投影反馈统一归 glow（2026-12 全站清理过 markdown 卡片、slug 扫码胶囊、MapEntryLinks、sitemap 卡片/标签、about CTA 的残留）。宿主自身的 `hover:bg-*`/`hover:text-*` 语义反馈可保留（如 LikeButton 的 rose 点赞预览、分页中性底、sitemap 标签变蓝）；输入框组件 FloatingInput/EmojiRichInput 用 `:hover-border="false"` 关掉自带 `hover:border-blue-600`（所有 `data-glow="field"` 包裹处都已传）
- **嵌套链接**：链接不能嵌套 ⇒ 卡片根节点不能是 `<a>`；封面/标题/分类/标签做成分立的兄弟 `<a>`、命中区互不重叠。
  不要用标题链接的 `after:absolute after:inset-0` 拉伸层盖住封面 `<a>`
- HomeGalleryTrack 卡片不做 rotateY/3D 倾斜（无 `--ry` / `perspective` / `preserve-3d`），横向 transform 只写在轨道上；别再给卡片加 3D 穿行效果
- 正文 markdown 富组件的 glow 挂点：折叠 `.markdown-details` 根、提示框 `.markdown-callout` 根（语义色用 `data-glow-tone="success|warning|error|info"`，色板在 pointer-glow.css，深色换提亮档）、大小/仓库卡片的 `<a>`/卡体、轮播每张 `.swiper-slide`、瀑布流 `.waterfall-img-wrapper`、代码块由 useMarkdownContent 给 `pre.shiki` 补属性（配套 `pre.shiki[data-glow]{overflow:clip}` 收 blur）、音乐是 MetingPlayer 模板根 div。旧的静态 `hover:border-blue-*` 已从这些卡片移除，别再加回
- **表格 glow 是双层结构**（useMarkdownTableTranspose 建）：`.markdown-table-shell`（外边框+圆角+`overflow:hidden`+data-glow）> `.markdown-table-wrap`（横向滚动+左右羽化 mask）> `table`（`border-collapse:separate;border-spacing:0`，th/td 无内边框）。外框不能并回 wrap：wrap 的羽化 `mask-image` 会把自身边框一起羽化
- **APlayer 把 `aplayer` 类直接加到传入的 container 自身**（`this.container.classList.add('aplayer')`，见 app/lib/aplayer/player.ts），不建子节点 ⇒ 给文章音乐播放器挂 glow 直接写 MetingPlayer.vue 模板根 div，别在构造后 `querySelector('.aplayer')`（选不到自身）
- **移动端（max-width:767px）与 prefers-reduced-motion 下光斑伪元素全部 `display:none`**，替代反馈是 pointer-glow.css 末尾媒体块里的交互态亮蓝 `outline` 内描边（`:hover/:active/:focus-visible/:has(:focus-visible)`，2px、offset -2px，深色换 blue-400、solid 变体换白；`data-glow="field"` 排除，输入框自带 focus 边框）；pointer-glow.client 插件在这两种条件下直接 return 不挂 pointermove。要调降级形态改这一处，别重新放开伪元素；`md:hidden` 的移动端专用小按钮（右下角悬浮钮等）也要挂 `data-glow="pill"` 才有降级描边；`:focus-visible` / `:has(:focus-visible)` 各自单独成条，旧内核缺这些伪类时只丢该条、不连累 `:hover/:active`；`data-glow-text` 的 hover 空心（`color: transparent`）媒体查询必须带 `(min-width: 768px)`，否则会把 `:hover` 报成 `hover:hover` 的触屏浏览器在伪元素被 `display:none` 后只剩透明字

## scoped CSS 里 `:global(A) B` 会丢掉 B

Vue SFC 的 scoped 编译把 `:global(A) B` 编译成 **`A`**（后代选择器 B 消失），声明因此落到错误元素上。

**症状**：`:global(html.site-loader-active) .overlay-scrollbar { display: none }` 编译成 `html.site-loader-active { display: none }` ⇒ 首屏加载器一加类，**整个 html 被隐藏**（body 高度 9102→0），页面全白；`:global(.dark) .marquee-word { color: … }` 编译成 `.dark { color: … }` ⇒ 颜色落到 html 上污染全站。

**How to apply:**
- 要作用于后代，**整段包进同一个 `:global()`**：`:global(html.x .y)`、`:global(.dark .z)`，不要写 `:global(html.x) .y`
- 排查手段：dev 下 `document.styleSheets` 里取该组件 style 标签的 `cssRules`，看 `selectorText` 是否与源码一致（后缀丢失一眼可见）
- 项目里凡是 `:global(...)` 后跟后代选择器的地方都要查一遍

## html 被 display:none 会毒化几何缓存

`html` 元素一旦 `display: none`，**body 与所有后代高度塌成 0**（实测 9102→0），并非只裁剪滚动。

**Why:** 几何驱动的动效（视差、横向滚动画廊、sticky 行程）在组件 `onMounted` 里量一次尺寸并缓存。遮罩期间若整页被隐藏，量到的就是 0 ⇒ 缓存写死 0 ⇒ 遮罩撤掉后动画永久失效，且**没有任何报错**（重算要等 resize 事件才触发）。`html, body { overflow: hidden }` 本身**不会**塌陷，塌陷只来自 display:none。

**How to apply:**
- 症状是「遮罩一过，页面动效集体失效」⇒ 先查 html 元素是不是被 display:none 了，别去查动画代码本身
- 组件里缓存几何前先确认容器有真实高度（`getBoundingClientRect().height > 0`），或改用 `ResizeObserver` 兜底
- `html` 与 `body` 同时 `overflow: hidden` 时，html 的值传播到视口、body 自己变成滚动容器 ⇒ 页内 `position: sticky` 在锁滚期间失去吸附（回到自然位置）、解锁时跳位；锁滚动只给 html 设（html 为 visible 时才只给 body 设），见 SiteLoader / Lightbox
- 定位手段：加/去可疑类名时对比 `getComputedStyle(document.documentElement).display` 与 `document.body.getBoundingClientRect().height`

## 首屏遮罩播完只显现视口内的渐入元素

遮罩结束 / 用户跳过时给**所有** `[data-scroll-reveal]` 元素打 `data-revealed` ⇒ 视口外元素永久跳过 IntersectionObserver ⇒ 全站滚动渐入一次性失效（元素直接 opacity:1，无过渡）。

**How to apply:** 只给当前视口内的元素打 `data-revealed`，视口外的留给 IntersectionObserver；视口内的元素本就会被 observer 立即命中，这段只是兜底。

## 滚动驱动的横向画廊（HomeGalleryTrack）

「最近写的」画廊主体是 sticky 叙事轨道，不是原生 overflow 横滚行：根 `sectionRef` 撑 `h-[300vh]`，内层 `sticky top-20 h-[calc(100svh-5rem)] overflow-hidden`，滚动进度映射成 track 的 `translate3d`；只有 `reduced` prop 才退化为普通文档流里的 `overflow-x-auto snap-x snap-mandatory` 横滚行（`md:snap-none` 关宽屏吸附）。

窄屏逐张吸附做在**轨道位移**上，不碰页面滚动位置：

- 进度→位移用阶梯映射：每段行程前 `SNAP_HOLD` 比例位移为 0（当前卡居中），其余 easeInOutCubic 缓动到下一张；停在多数位置时卡片都是居中的
- 停下（debounce `SNAP_IDLE_MS`=120ms）后只有离**最近一张**居中位 ≥ `SNAP_MIN_DISTANCE`(0.3) 卡步长才补位（每张居中位周围是死区，离得近不动）；目标取**顺着最近滚动方向**的前方那张（向下 ceil / 向上 floor / 方向未知 round），绝不往回拽，否则慢滚一停一续来回打架
- tween 补的位移记为 `snapOffset`；用户再滚动时取消 tween 并用 rAF 把偏移按帧衰减到 0（×`SNAP_OFFSET_DECAY`=0.7，<0.5px 清零）——不能按 scroll 事件衰减，轻滚只触发一两次 scroll 会让偏移残留
- 几何（卡宽 / 步长 / `firstLeft` / `maxTranslate`）在 mount 与 resize 量一次并缓存；measure / resize 必须取消 tween / 衰减并清零偏移；`lastTranslate` 始终记实际写入位移，measure 反推轨道基准左缘要用它抵消
- 不要给根滚动容器加 scroll-snap：会干扰路由滚动 / 还原与首屏遮罩期间的 sticky

横向输入（触控板横滑 / 横向滚轮 / Shift+滚轮）走一个 wheel 适配，不另起 transform 通道：

- 监听挂在卡片裁切视口 `viewportRef`（模板里非 reduced 为 `overflow-hidden`、reduced 为 `overflow-x-auto` 的那层），**不要挂 `sectionRef`**：section 是 300vh，挂根会让标题区、进度轨、sticky 居中产生的上下空白全都接管横向 wheel
- 仅在 `(hover:hover) and (pointer:fine)` 时注册这个 `{ passive:false }` 监听；触屏走原生触摸滚动，触摸过程不产生 wheel，挂 non-passive 监听没有作用对象还可能干扰滚动合成
- 只在 `abs(deltaX)>abs(deltaY)`（横滑 / 横滚轮）或 `shiftKey && deltaY`（Shift+滚轮，平台可能把横向量落在 Y）时 `preventDefault`，按 `deltaMode`（1 行 ×`WHEEL_LINE_PX`=16、2 页 ×`innerHeight`）折算像素后 `window.scrollBy(0, px)`，复用同一条 scrollY→位移管线；普通纵向 wheel 直接放行，不锁页面，滚到行程两端自然进入相邻章节
- `reduced` 模式 handler 直接 return（该层自身就是可横滚的 snap 容器）

卡片**不做 rotateY / 3D 倾斜**：不要给 `[data-gallery-card]` 写 `--ry`、`perspective`、`transform-style:preserve-3d` 或内联 rotateY，横向 transform 只写在 track 上。卡片宽 `w-[78vw] max-w-100`，几何用 `offsetWidth / offsetLeft` 量布局尺寸（不受 transform 影响）。

## 改动 SSR head link 的属性会让 Unhead 水合重复插入

Unhead 客户端水合按 `dedupeKey` 认领 SSR head 标签（link 无 key 时为 `link:rel:href`）：首屏内联 onload 把 `rel="preload"` 改成 `stylesheet` 后，SSR 标签 key 对不上 ⇒ Unhead 新建一个同样的 link 插进 head（实测两个 stylesheet 节点）。换 `media` 改法同理，且认领成功时 trackCtx 会把被脚本改过的属性写回 SSR 值。

**How to apply:**
- 不要改写 Unhead 管理的 SSR 标签属性；preload 链接保持 `rel="preload"` 不动，在 onload 里 `document.createElement('link')` 另建 stylesheet 节点插入（见 nuxt.config.ts `font.css` 项）
- 验证：水合后 `document.querySelectorAll('link[href*=font.css]')` 的 stylesheet 只有 1 个、`document.styleSheets` 里 1 条
