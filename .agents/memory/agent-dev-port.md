---
name: agent-dev-port
description: dev server 常驻 3000（绑 [::1]）；Agent、E2E、用户共用同一个服务——已启动就复用、没启动就自启；绝不 kill 已在跑的 dev，自启的在收尾时确认子进程真的退出
metadata:
  type: feedback
---

**dev server 只认一个端口：`http://localhost:3000`。Agent 起服务、Playwright E2E、/audit 脚本全部以它为准：先探测，有服务就复用，没有就自启。**

## 为什么

- Nuxt dev 不支持同一仓库起端口不同的多实例：`.nuxt/nuxt.lock` 是项目级锁，已有 dev 在跑时再执行 `bun run dev`（即使换了端口）会直接退出，所以 Agent 与用户只能共用同一个 dev 进程。
- 单一端口让 Agent、E2E、/audit 与用户自起的 dev 共用同一服务，不用猜"谁在哪个端口"。
- Nuxt dev 绑定 `[::1]`：`http://localhost:3000` 可达，`127.0.0.1:3000` 未必通。

## 怎么做

- 起服务前先探测：`Get-NetTCPConnection -LocalPort 3000 -State Listen`（或直接请求 `http://localhost:3000`）；有服务就直接复用，**绝不 kill 或重启它**。
- 没服务才自启：`bun run dev`（默认 3000，无需再设 PORT）。启动输出里的「Local:」才是实际端口，以它为准。
- 自启的服务在任务结束时收尾：对 `bun run dev` 的 PowerShell 包装按 Ctrl+C 可能只杀包装、留下 node 子进程继续占端口；要清只能按 PID 且先核对进程确是自己起的（命令行 / 启动时间），不可按端口盲目 kill。
- 自启进程被杀后可能残留 `.nuxt/nuxt.lock` 挡死下次 dev，兜底删除该 lock 文件（Playwright 的 webServer 命令已内置先清 lock 再起）。

相关：[[post-change-lint-chain]]；E2E 侧细节见 domains/e2e.md，/audit 流程见 domains/ops.md
