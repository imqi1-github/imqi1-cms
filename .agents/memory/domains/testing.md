---
name: domain-testing
description: bun:test 隔离、mock.module 泄漏、preload 插件注入、类型替身与 composable 测试踩坑
metadata:
  type: project
---

# 测试：bun:test 基础设施

> 何时读：改 `test/`、`scripts/test.ts`、`bunfig.toml`、`test/helpers/*`，或写/改单测与集成测前。

## 本域索引

- **bun test 加 --isolate 根治跨文件污染** — 默认 --no-isolate ⇒ 跨文件共享 globalThis + 模块缓存 ⇒ 污染（实测 767 fail→0）；scripts/test.ts 必带 --isolate --max-concurrency=1；--isolate 不影响同文件内共享，故同文件仍要 snapshot/restore
- **bun mock.module 全进程泄漏 → 集成测试放 test/zz-late/** — mock.module 无法撤销且按文件字典序向后污染 ⇒ mock server 工具模块的集成测试放 test/zz-late/api/；mock 与真实现同文件也不行（会连真实 import 一起替换 ⇒ 断言静默通过）⇒ 拆两文件
- **sharedFake snapshot/restore 源头治污染** — bun-preload 全局 beforeEach(setImmediate 推迟一拍) + afterEach 拍/还 sharedFake 状态，根除「上个测试 on() 永久覆盖」；fake-prisma 未注册 handler 返 null 模拟「记录不存在」
- **bun-preload plugin 注入判定 includes→startsWith** — src.includes('setup-composable-globals') 会被注释里出现的关键字误判 ⇒ 改 src.startsWith('import "..."')；plugin 注入判定统一用 startsWith
- **A: 盘上 bun 插件 onLoad 不触发 ⇒ preload 按 argv 兜底** — 1.4.4/1.5.0 皆然（非新版回归）；composables 靠 preload 逐文件兜底注入，自建插件的 4 个测试改用 test/helpers/meta-switch.ts；全套 3923/0
- **app/composables 测试 happy-dom + effectScope 三件套** — happy-dom 每 test 起新 Window 并挂 globalThis；布局尺寸用 Object.defineProperty 强写；生命周期警告用 effectScope 包或过滤 [Vue warn]；busy 测试用 setTimeout 10ms；import.meta.client 模块级不可在测试改
- **test-globals.d.ts declare global 必须非可选** — 用 declare global 扩 globalThis；声明必须非可选（`var $fetch: $Fetch`），写 | undefined 会污染 app/server 并冒 30+ 个 TS18048
- **test helper handler 签名用 (e: never) => T** — 参数 contravariant，H3Event 是 unknown 的子类型 ⇒ 只能写 (e: never) => T；12 个集成测文件 ~140 个 TS2345 全因此修

## bun test 加 --isolate 根治跨文件污染

`bun:test` 默认 **`--no-isolate`**：所有 `.test.ts` 共享同一个 `globalThis` + 同一个 module cache + 同一个 process。跨文件副作用全部泄漏：

- `mock.module("...", ...)` 注册**永久生效**(后注册的覆盖前者,但所有 import 拿到的是注册的版本),无法撤销
- `Object.assign(globalThis, ...)` 写到跨文件仍可见
- `globalThis.__xxx` 单例跨文件复用
- 顶层 `await import(...)` 在 bun 启动阶段就跑完,跨文件共享模块缓存

**后果(2026-09-28 实测 767 测试失败 → 0 失败)**:
- "请先登录" 182 次:`auth.global.test.ts` mock `#server/lib/auth` 的 `getUser` 后,后续 admin 测试 `getUser` 全拿 mock 返 null
- "useNuxtApp is not defined" 9 次:composable 测试覆盖了 globalThis.document/window 后没还原
- "document is not defined" 37 次:aplayer 测试覆盖后 `win.close()` 让原 ref 失效
- sharedFake.on() 永久覆盖、`db down` 雪崩、`redis.scan is not a function` 8 次等

**根除方案(必带)**:在 `scripts/test.ts` 给 `bun test` 加 **`--isolate`**:

```ts
const cmd = [
  "bun", "test",
  "--isolate",                    // ← 核心:每个 .test.ts fresh globalThis + fresh module cache
  "--max-concurrency=1",          // 同文件内串行(默认 --max-concurrency=20 会并发污染同文件状态)
  "--path-ignore-patterns", "{mini,node_modules}/**",
  ...pattern, ...args,
];
```

`--isolate` 让每个 .test.ts 跑在独立 worker(globalThis 隔离 + module cache 隔离),`mock.module` 只在当前 worker 生效,`globalThis` 单例不跨 worker 复用。

**Why:** 用户 2026-09-28 验证:加 `--isolate` 一行,无需重排文件、无需 `test/zz-late/` 物理隔离、无需每个测试手写 `beforeEach` 还原,可直接撤销此前 7 个污染修复 commit(8896cfa / 6dc532f / 16cb7ec / c9a44e6 / 015f957 / a615fe7 / 332f208)。

**How to apply:**
- `scripts/test.ts` 是唯一入口,改这一处全仓生效
- `--isolate` **不影响同文件内**测试间共享 globalThis(同 worker),所以同文件内的 snapshot/restore 仍必要(`bun-preload.ts` 的 `__imqiSessionStore` 删除、单例 reset 等)
- 不需要 `--isolate` 才能修的少数小问题(被 `--isolate` 暴露但跟污染无关):
  - `bun-preload.ts` plugin 注入判定 `includes("setup-composable-globals")` → `startsWith('import "..."')`(注释字符串误判)
  - `test/integration/real/db/_smoke.test.ts` 改顺序:先 `resetDb()` 再 `seedContent()`(避 init-db 显式 cid=1 与 SERIAL nextval=1 的 P2002)
  - `test/zz-late/routes/sitemap-xml.test.ts` 补 `informations.findMany` handler(`getSiteSettings` 走 findMany 不是 findUnique)
- 撤销此前 zz-late 物理隔离等绕过式修复后,如果个别测试还依赖"上一个测试留下的 handler",需在该测试 body 显式 `sharedFake.on(...)` 注册

### 副作用:mock throw / Error 构造触发 "Unhandled error between tests"

写「依赖故障」类测试(模拟 SMTP/Prisma 抛错)时遇到**非 fail 但有 unhandled** 报警:`3 pass / 0 fail / 1 error`,exit code 1。根因不在 mock 本身(throw 在 handler 内被 catch,500 正常返回),而是 bun:test 对 **栈敏感的 Error 构造 + 顶层 helper 调用**有嗅探:

- ❌ `Object.assign(new Error("msg"), { code: "..." })`:辅助函数 `makeSmtpError()` 在 test body 外顶层被 import 时,某些场景栈捕获触发 unhandled。
- ❌ 直接 `throw e` 在 test body 顶层(在 `expect()` 之外):会被 bun:test 当作 unhandled。
- ✅ mock factory 内 `throw`(在 handler 里 catch):正常返回 500,不触发 unhandled。
- ✅ 用 `mock.module(..., () => ({ x: async () => { throw e } }))`:工厂返回的对象在调用时才 throw,栈捕获在 handler 调用栈,正常被 handler catch。

**`?fresh` 不靠谱**:bun 文档提的 `?fresh=1` query 在 mock.module 切换后**不一定**让 handler 重新解析,实测仍用旧 binding。**正确是**:handler 顶层 `import { x } from "#server/utils/mail"` 是 live binding,后续 `mock.module` 会让新 import 拿到 mock,但**已缓存的 binding** 也会指向新值(ESM live semantics);不要 `await import("?fresh")` 折腾。

**How to apply:**
- 写 mock throw 测试,**异常在 mock factory 内 `throw`**,不在 test body 顶层 `throw`
- 错误对象在 test body 内 `const e = new Error(...) as Error & { code?: string }; e.code = "...";` 后**立即**塞进 mock factory(不抽 helper 函数)
- handler 内 catch 后用 `console.error` 吞掉原始 error,只返 500 给客户端(`server/api/admin/mail/test.post.ts:46` 范式);测试断言 message 不外泄敏感信息即可

### `expect(promise).resolves/rejects` 前面必须 `await`(IDE 误报勿信)

ESLint `no-floating-promises` 看到 `expect(promise).resolves.toEqual(...)` 链返回 promise 类型,会标红提示"前面加 await 是冗余"。**这是误报,不要去掉 `await`**。

**2026-09-28 实测四种组合:**

| 调用 | 测试结果 |
|---|---|
| `expect(Promise.reject(new Error("boom"))).rejects.toThrow("boom")` 不 await | **PASS**(假阳性,reject 被吞成 unhandled,test 函数立即返回,框架看不到失败) |
| `await expect(Promise.reject(...)).rejects.toThrow("boom")` | PASS(正确捕获) |
| `expect(Promise.resolve(1)).resolves.toBe(999)` 不 await | **FAIL**(bun:test 内部对 `.resolves` lazy await,值校验失败时同步抛) |
| `await expect(Promise.resolve(1)).resolves.toBe(1)` | PASS |

**Why:**
- `.resolves` 是 lazy proxy,即使外层不 await,bun:test 内部链 await 了 promise — 看起来 IDE 提示没错
- **但 `.rejects` 不 await 时,rejection 不会被 catch,unhandled rejection 出现 + test 函数立即 return → 测试假过**(致命,bug 漏检)
- 异步函数 await reject chain 才能让 chain 的 rejection 传到 bun:test 的 catch,转成 fail

**How to apply:**
- 写 `expect(...).resolves` 或 `.rejects` 时**一律 await**,不论 IDE 怎么标红
- 在 `eslint.config.mjs` 加 `allow-empty-catch` / 关闭 `no-floating-promises` 在 test 目录局部,或加 `// eslint-disable-next-line no-floating-promises` 注释(优先保留 await,避免人类读代码疑虑)
- 写新测试前,先 `bun run test path/to/new.test.ts` 确认 PASS 再 commit;假阳性在单跑看不出,只能靠全量跑或反向用例(rejection 真发生时测试是否 fail)验证

## bun mock.module 全进程泄漏 → 集成测试放 test/zz-late/

> ⚠️ **2026-09-28 根除方案**:`scripts/test.ts` 给 `bun test` 加 **`--isolate`** 后,跨文件 mock.module 污染被切断,`test/zz-late/` 物理隔离退化为防御纵深(防同文件内测试间互踩)。详见 `domains/testing.md` 的「bun test 加 --isolate 根治跨文件污染」。本条目保留作为"如果不开 --isolate 怎么避"的历史方案。

`bun:test` 的 `mock.module` 一旦注册就**整进程生效且无法撤销**（`mock.restore()` 不还原模块 mock，实测确认），后加载文件的注册会覆盖先加载的，但先注册的 mock 会污染之后**首次 import** 真实模块的所有文件。bun 按路径字典序跑文件（api < middleware < plugins < routes < utils < shared）。

**后果**：在 `test/unit/server/api/` 里 `mock.module("#server/utils/cos"|"safe-fetch"|"rss"|"mail")` 写接口测试，会让 `test/unit/server/utils/` 下测**真实模块**的测试（cos.test、safe-fetch.test、mail.test、rss 相关）拿到假件而全挂（2026-09-26 实测 45 个失败全源于此）。

**约定**：需要 mock server 工具模块的「集成型」测试文件统一放 **`test/zz-late/api/`**（字典序在所有真实模块测试之后、shared 纯函数测试之前，shared 不受影响）。现有 9 个文件覆盖 41 个此前未测的公开/admin 端点（comments.post 全矩阵、links 提交链、附件上传链、data export/import、footprint/blog-network 等）。

相关坑：
- **同文件内 mock 也会替换本文件的真实导入**（2026-09-26 实测：一个文件里先 `await import("#server/utils/qqwry")` 测真实现、再 `mock.module("#server/utils/qqwry", ...)` 测分支，真实现部分全部命中假件→断言走 `if (detail === null)` 兜底分支静默通过、coverage 0%，是 coverage 才暴露的）。→ **测真实现与 mock 它必须拆成两个文件**，真实现文件名排在 mock 文件**之前**（`qqwry.test.ts` / `zz-ip-location.test.ts`）。
- `test/types/nitro-globals.d.ts`（test/tsconfig include 的按需全局声明处）：测试 import 链把用 nitro 专属全局的 server 文件拖进 test 编译图时会报 Cannot find name——缺什么补什么（本次补了 `sendRedirect`/`readFormData`，并给 `useRuntimeConfig` 加了 `amapUseServerProxy?`）。
- sharedFake（`#test/helpers/fake-prisma`）注册按「最后注册者胜」：同模型同方法只能有一份 handler，跨 handler 复用时在 handler 内按 `where` 形态分流（见 public-map 的 comments.findMany、public-home 的 contents.findMany），别注册两份互相覆盖；**跨文件也会互相覆盖**，所以需要假件的文件在 `beforeEach` 里重新注册（见 zz-rss.test.ts 的 `registerFakes()`），否则会被后跑文件的注册抢走。
- `test/unit/real/` 放「要测真实现、不需要 mock」的文件（字典序最早，无污染风险）：captcha（真实 WASM 栅格化）、qqwry（真 ipdb）、prisma（真 PrismaClient + isPrismaNotFoundError）。
- `test/zz-late/zzz/` 放**最后**才能跑的 mock 文件（rss-scheduler：它 mock 掉 `#server/utils/rss`，必须排在 `test/unit/server/utils/zz-rss.test.ts` 之后——注意 `utils` 排在 `plugins` 前但 `zz-late` 在后，故整体移出 plugins 目录）。
- `test/unit/server/utils/zz-rss.test.ts`：需 mock `safe-fetch` 又要排在其真实测试（safe-fetch.test）之后，故用 `zz-` 前缀留在同目录（`u<n<z`）。

### app/composables 测试（Nuxt auto-import 全局桩）

`bun:test` 默认无 Nuxt 编译器、`useState`/`ref`/`watch`/`useNuxtApp`/`useRoute`/`navigateTo`/`$fetch` 都不是全局符号；裸 DOM（`localStorage`/`CSS`/`HTMLElement`）同样缺失。**不能**在 test 文件 inline 给 globalThis 赋值——ESM `import` 全部 hoisted，赋值语句永远在 `import "~/composables/..."` 之后执行，composable 内部调用已经 ReferenceError。

通过 **bunfig.toml `[test] preload` + `Bun.plugin`** 解决：
- `bunfig.toml`：`[test] preload = ["./test/helpers/bun-preload.ts"]`
- `bun-preload.ts`：注册 plugin，`onLoad` 仅匹配 `test/unit/app/composables/*.test.ts`，**首行注入 `import "./setup-composable-globals"`**
- `setup-composable-globals.ts`：用 vue 真 `ref/watch/computed/...` + 自写的 `useState/useNuxtApp/useRoute/$fetch/navigateTo` 装到 globalThis（`writable: true` 让 mock 测试仍能覆盖）

**绝不能上 plugin 改写 `app/composables/*.ts`**：
- 注入 `import.meta.client = true` 会让 tsc/eslint 看到这些行 → 报「Cannot find name 'ref'」/lint 改规则 → 整仓库 typecheck + eslint 全红
- plugin `onLoad` 会拦截 mock.module 链，破坏 vue-sonner 等 mock 的完整性（`useToast` 测试需要 `mock.module("vue-sonner", ...)`）
- 受影响 composable（`useAdminPageSize` 用 `import.meta.client` 守 `localStorage.getItem`）测试断言只能覆盖「client=false 兜底」分支；要测「client=true 读 storage」必须加 happy-dom/jsdom（不在仓库依赖，本轮不动）

**已测**：usePageTitle/useConfirm/useToast/useFadeOutOnNavigate/useLivePhoto(纯函数)/useAdminPageSize(fallback)/useLightbox(不依赖 module state 的部分)。

## sharedFake snapshot/restore 源头治污染

sharedFake（`#test/helpers/fake-prisma`）的 `on(key, handler)` 调用永久改写进程级 `state`，没有撤销机制；测试 A body 里 `sharedFake.on("users", "update", throwFn)` 会污染测试 B 的 `setSession → prisma.users.update` 抛 uniq。

**治本方案（2026-09-28 落地）**：
1. `fake-prisma.ts` 加 `snapshot()` / `restore(snap)` 两个方法
2. `bun-preload.ts`（已存在 bunfig.toml preload）注册全局：
   - `beforeEach(async)` 用 `setImmediate` 推迟到当前 macrotask 结束后再拍快照（否则 file 级 beforeEach 里的 registerXxxFakes 还没跑完就被拍走，afterEach 还原时会把它们误删）
   - `afterEach` 还原到 perTestSnap

**Why:** 比「每个测试文件自己写 afterEach 调用 registerAuthFakes()」更源头；改动只动 2 个 helper，不污染 100+ 测试文件。

**How to apply:** 任何 `bun:test` 全局 hook 都加在 `test/helpers/bun-preload.ts`。mock.module 的跨文件泄漏问题（memory `bun-mock-module-leak-zz-late-layout`）依然无解——那只得靠把文件挪到 `test/zz-late/` 字典序末尾，或不用 mock.module 改用 sharedFake.on 模式（如本次修的 `admin-cache-clear-handler.test.ts`）。

**配套行为变更**：未注册的 handler 现在返 `null`（原本抛 "未设置"）—— 模拟真实 Prisma 「记录不存在」语义，让缺 registerMetasFakes 的测试不再因「假件未注册」崩，转而由断言形态失败暴露。

## bun-preload plugin 注入判定 includes→startsWith

`test/helpers/bun-preload.ts` 的 Bun.plugin 给 `test/unit/app/composables/*.test.ts` 注入首行 `import "#test/unit/app/composables/setup-composable-globals";`。**判定"已注入"必须用 `src.startsWith('import "..."')`,不能用 `src.includes("setup-composable-globals")`**。

**坑(2026-09-28 实测):** `usePlayerManager.test.ts` 注释里出现"setup-composable-globals 提供了 useNuxtApp stub"字面量,`src.includes("setup-composable-globals")` 返 true → `patched === src`(没注入首行 import)→ `useNuxtApp` 未注册到 globalThis → 3 个测试全部 `ReferenceError: useNuxtApp is not defined`。

**Why:** 注释、字符串、文档链接里都可能包含注入关键字字面量,`includes` 会把它们当成"已注入"。`startsWith` 严格按首行实际 import 判定,不会误命中。

**How to apply:**
- `bun-preload.ts` plugin 注入判定:
  ```ts
  // ❌ 会被注释/字符串误命中
  const patched = src.includes("setup-composable-globals") ? src : `import "...";\n${src}`;
  // ✅ 按实际 import 判定
  const alreadyInjected = src.startsWith('import "#test/unit/app/composables/setup-composable-globals";');
  const patched = alreadyInjected ? src : `import "#test/unit/app/composables/setup-composable-globals";\n${src}`;
  ```
- 类似 plugin 注入判定都用 `startsWith('import "<模块路径>";')` 而不是 `includes`
- 写新 composable 测试时,若测试文件 import composable 报错说 Nuxt 全局未定义,先看 `setup-composable-globals` 是否被注入(注释里写关键字字符串会导致 plugin 漏注入)

## A: 盘上 bun 插件 onLoad 不触发 ⇒ preload 按 argv 兜底

**现象**：`bun run test` 大批 `ReferenceError: useState/ref/localStorage is not defined`（`test/unit/app/composables/*`），外加 4 个自建 `Bun.plugin` 的测试文件断言失败。

**根因**：**bun 在 A: 盘上从不调用 `Bun.plugin` 的 `onLoad`**（探针实测：C: 盘正常触发、A: 盘 0 次；**1.4.4 与 1.5.0 行为一致，不是新版本回归**；`target:"bun"`、字符串 filter 都无效）。preload 本身执行正常（DB_NAME 注入、console 过滤都在跑）。

**已修 ① composables 注入**：`test/helpers/bun-preload.ts` 在插件之外加兜底——`--isolate` 下 preload **逐文件执行**且 `process.argv` 只含当前测试文件，故按 argv 匹配 `test/unit/app/composables/*.test.ts` 时 `await import("#test/unit/app/composables/setup-composable-globals")`（作用域不变，不污染其它测试；非 `--isolate` 模式仍依赖插件，本就不支持）。

**已修 ② 自建插件的 4 个测试**（`useMarkdownTableTranspose` / `useScrollbarTheme` / `auth.global` / `site-settings.server`）：改用 `test/helpers/meta-switch.ts` 的 `mockMetaSwitchedModule(specifier, modulePath, replacements)`——改写副本落 `test/.tmp/`、用**绝对 file URL** 动态 import（`#test/...` 别名在动态 import 里不解析）、载入后即删，再 `mock.module` 顶替原 specifier，测试里原有 `await import("~/...")` 不用改；要求被测模块无相对导入（4 个都满足）。全套 3923 通过 / 0 失败。

相关：`domains/testing.md` 的「bun-preload plugin 注入判定 includes→startsWith」、`domains/testing.md` 的「app/composables 测试 happy-dom + effectScope 三件套」

## app/composables 测试 happy-dom + effectScope 三件套

**happy-dom 起步 + DOM 挂 globalThis**:每个 test 起新 `Window()` 实例 + `beforeEach` 把它挂到 `globalThis.window/document/ResizeObserver/requestAnimationFrame/matchMedia/addEventListener/...`。一次性 Window 跨 test 会被 ResizeObserver/scroll listener 残留污染。`afterEach` 调 `win.close()`。`happy-dom` 已加 devDependency。

**element 布局尺寸必须 Object.defineProperty 强写**:happy-dom 默认 clientHeight/scrollHeight 都是 0 或相等,不会触发"内容超出"分支。`Object.defineProperty(el, 'scrollHeight', {configurable, value: 300})` 这套最稳。

**Vue 生命周期警告过滤**:`onMounted/onUnmounted` 在 setup 外调用,Vue dev 模式 console.warn 刷屏。两种解法,选一:
1. `const scope = effectScope(); const r = scope.run(() => useComposable(...)); scope.stop()` —— 把 onMounted 包进当前 scope,**但 scope.stop() 在 finally 会断开 watch 响应** → 需要后续触发响应的测试不能 finally stop,要把 scope 延后到测试结束才 stop。
2. `const origWarn = console.warn; beforeEach(() => { console.warn = (...a) => a[0]?.startsWith?.('[Vue warn]') ? undefined : origWarn(...a) })` —— 简单粗暴,无视 warning,只过滤 [Vue warn] 前缀不影响其它。

**Vue 真实 watch 与 mock.globalThis 的 stub watch 不可混用**:`app/composables/*.ts` 内 `import { ref, watch } from 'vue'`(实 vue)与全局 stub `watch = () => {}` 是两套。`Vue warn: Invalid watch source: { value: null }` 表示 source 不是真 ref——必须 `ref(null)`(从 'vue')而非 `{ value: null }`。flush:'post' watch 需 `await nextTick()` 才触发。

**busy / setTimeout 0 vs await Promise.resolve()**:useEditorAutosave 类的并发测试,`saveNow("manual")` 后 `release()` 必须等 refreshCsrf 微任务跑完才能调到 save —— 单 `await Promise.resolve()` 不够(顺序不可控),用 `await new Promise(r => setTimeout(r, 10))` 最稳。

**import.meta.client 在 bun:test 无法改**:这是模块级 Vite 编译期常量,bun:test 默认 undefined。测试顶层 `import.meta.client = true` 改的是测试模块的 meta,**源码模块独立**,改不到。`Bun.plugin` 在 `app/composables/*.ts` 注 `import.meta.client = true` 会污染 tsc/eslint + 破坏 mock.module 链(见 `domains/testing.md` 的「bun mock.module 全进程泄漏 → 集成测试放 test/zz-late/」)。结论:依赖 `import.meta.client` 真值的代码无法在 bun:test 触发真实分支,fallback 路径覆盖即可,client 分支靠手工 dev 验证。

**当前已被 import.meta.client 守卫挡住的 composables(2026-09-26 摸排)**:
- `useAdminPageSize` readStored/watch 写回
- `useMarkdownTableTranspose` mount/cleanup
- `useScrollRaf` 订阅 + scroll listener
- `useAuth` checkAuthStatus
- `useMarkdownContent` mount 全链路(含 9 类容器挂载、表格转置、实况照片兼容)
- `useMarkdownImages` mount(被 useMarkdownContent 嵌套,同命运)
- `useMarkdownWidgets` mount(同上)
- `useFadeOutOnNavigate` line 20 fadeDuration 挂起分支
- `useScrollbarTheme` style 切换(看代码确认)
- `useEmojiRichInput` onMounted 整体行为(readDom 等纯函数可单测,主体 onMounted 不行)

**happy-dom type clash**:happy-dom 自带 HTMLElement 类型,import 后遮蔽全局同名,test 文件中 `as unknown as HTMLElement` 需 `InstanceType<typeof win.HTMLElement>` 拿实例类型而非 global HTMLElement。

**cancelAnimationFrame 类型**:happy-dom 期待 `Immediate`(Node.js setImmediate 返回值),不是 number。cast `as unknown as never` 或用 `(handle: number) => win.cancelAnimationFrame(handle as never)` 解决 typecheck。

**同进程 mock.module 污染影响边界测试**:`test/unit/server/routes/uploads.test.ts` 在文件顶部 `mock.module("#server/utils/attachment-file", ...)` 整体替换 `getUploadsDir`(用自家 temp dir,而非走 `process.env.UPLOADS_DIR`)。如果它先于 `test/unit/server/utils/attachment-file.test.ts` 跑(或字典序随机在前),后者的 `getUploadsDir()` 拿到的是 mock 版本 → 断言 process.env 边界(空/空白/trim)全挂。**解决办法**:attachment-file.test.ts 只能覆盖主路径(默认、绝对、相对),UPLOADS_DIR 边界写在注释里说明受 mock 污染,留给 dev 手工 + production 部署验证。同样的污染风险:任何 mock 了热门 util 模块的测试文件,都会让后续同进程测试对该 util 的边界断言失真 → 想覆盖边界就把边界测试拆到 zz-late/ 或独立子进程跑。

## test-globals.d.ts declare global 必须非可选

`test/helpers/test-globals.d.ts` 通过 `declare global { var x: T }` 给 globalThis 扩展 Nuxt 运行时注入的属性类型（如 `$fetch: $Fetch`），让 test 里 `typeof globalThis.$fetch` 能解析、`(globalThis as { $fetch?: typeof globalThis.$fetch }).$fetch = mock` 不再报 TS2339/TS2352。

**核心规则**：声明必须**非可选**（`var $fetch: $Fetch`），**绝不**写 `var $fetch: $Fetch | undefined`。

**Why**: vue-tsc references 模式下 5 个 tsconfig（app/server/shared/node/test）共享全局符号表；test 里的 `declare global` 会污染其他 4 个 tsconfig 的全局上下文。实测：把声明写成 `$fetch | undefined` 时，app 端 vue-tsc 推断 `globalThis.$fetch` 可选，触发 TS18048 `'$fetch' is possibly 'undefined'` 误报（一次跑出 30+ 个 app/ 文件报错）。非可选声明匹配 Nuxt 运行时真实语义（$fetch 运行时必有），app 端推断正常。

**How to apply**:
- 给 globalThis 加属性时：`declare global { var x: T }`（非可选）+ 文件末尾 `export {}` 让文件成 module
- 不要写 `| undefined`，即便属性在某些环境"可能"不存在
- 无类型 npm 包的 declare module 参照 `shared/bcryptjs.d.ts` / `shared/meting-core.d.ts` / `shared/markdown-it-container.d.ts` 放 shared/ 下（shared/**/*.d.ts 被 .nuxt/tsconfig.app.json 显式 include）

**同一污染的另一面：test 文件 import server 的 Nitro 插件/中间件 → 反而把 server 工程自身的类型检查搞挂**（2026-11-06 实测）：test/tsconfig.json 的 `paths` 把 `#server/*` 映射到 `../server/*`，于是 `await import("#server/plugins/cache-control")` 会让该文件**在 test 工程里再编译一遍**；test 工程的 `types: ["bun-types"]` 不含 Nuxt/Nitro 的类型增强 → `nitroApp.hooks.hook("beforeResponse", cb)` 的 cb 形参被推成 `{ body: unknown }`（render:response 的签名）→ **server 工程跟着报一堆 TS2345**（错误信息里看不出是 test 工程引起的，只显示 `server/plugins/xxx.ts`）。
→ **纯逻辑放 `server/utils/`（不依赖 Nitro 类型），test 只 import util**；需要 Nitro 类型的插件/中间件不要被 test 直接 import。
→ 排查手法：把新 test 文件移走再跑 `bunx nuxi typecheck`，若错误消失就是这个原因（不是代码写错）。

## test helper handler 签名用 (e: never) => T

test helper（`callAdmin` / `callDbAdmin` 等）接收 nitro `defineEventHandler` 的参数签名统一用 `(e: never) => T`，**不是** `(e: unknown) => Promise<unknown>`。

**Why**: TypeScript 函数参数是 contravariant（逆变）的。nitro 的 `defineEventHandler` 返回 `EventHandler<EventHandlerRequest, ...>`，实际签名是 `(event: H3Event) => something`。由于 `never` 是所有类型的子类型，contravariant 翻转后 accepts H3Event 的函数是 accepts never 的函数的**子类型**，可赋值。但 accepts H3Event 的函数**不能**赋给 accepts unknown 的函数（unknown 是顶层，handler 不能处理 unknown 入参）—— 后者触发 TS2345 `Argument of type 'EventHandler<...>' is not assignable to parameter of type '(e: unknown) => Promise<unknown>'`。实测：test/integration/real/* 12 个文件、~140 个 TS2345 全因此改对。

**How to apply**:
- 所有 test helper（callAdmin、callDbAdmin 等）接收 nitro handler 的参数统一 `(e: never) => T` 形式，T 是 handler 真实返回类型（generic 默认 unknown）
- 实现里 `return handler(makeEvent(opts).event as never) as T`
- 不要用 `(e: any) => any`（绕过类型校验丢失 narrowing）
- `callAdmin`（test/helpers/admin.ts）和 `callDbAdmin`（test/integration/real/_helpers.ts）已统一此模式，新 helper 沿用
