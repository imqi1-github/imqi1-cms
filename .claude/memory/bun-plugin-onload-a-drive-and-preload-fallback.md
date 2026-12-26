---
name: bun-plugin-onload-a-drive-and-preload-fallback
description: 本机 A: 盘上 bun（1.4.4 与 1.5.0 一样）从不触发 Bun.plugin 的 onLoad ⇒ 靠插件注入/改写 import.meta 的测试集体失败；已改 preload argv 兜底 + test/helpers/meta-switch.ts，全套 3923/0
metadata:
  type: project
---

**现象**：`bun run test` 大批 `ReferenceError: useState/ref/localStorage is not defined`（`test/unit/app/composables/*`），外加 4 个自建 `Bun.plugin` 的测试文件断言失败。

**根因**：**bun 在 A: 盘上从不调用 `Bun.plugin` 的 `onLoad`**（探针实测：C: 盘正常触发、A: 盘 0 次；**1.4.4 与 1.5.0 行为一致，不是新版本回归**；`target:"bun"`、字符串 filter 都无效）。preload 本身执行正常（DB_NAME 注入、console 过滤都在跑）。

**已修 ① composables 注入**：`test/helpers/bun-preload.ts` 在插件之外加兜底——`--isolate` 下 preload **逐文件执行**且 `process.argv` 只含当前测试文件，故按 argv 匹配 `test/unit/app/composables/*.test.ts` 时 `await import("#test/unit/app/composables/setup-composable-globals")`（作用域不变，不污染其它测试；非 `--isolate` 模式仍依赖插件，本就不支持）。

**已修 ② 自建插件的 4 个测试**（`useMarkdownTableTranspose` / `useScrollbarTheme` / `auth.global` / `site-settings.server`）：改用 `test/helpers/meta-switch.ts` 的 `mockMetaSwitchedModule(specifier, modulePath, replacements)`——改写副本落 `test/.tmp/`、用**绝对 file URL** 动态 import（`#test/...` 别名在动态 import 里不解析）、载入后即删，再 `mock.module` 顶替原 specifier，测试里原有 `await import("~/...")` 不用改；要求被测模块无相对导入（4 个都满足）。全套 3923 通过 / 0 失败。

相关：[[bun-preload-plugin-include-needle-hazard]]、[[composable-test-happy-dom-effectscope]]
