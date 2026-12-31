---
name: agent-dev-port
description: Agent 自己起 dev server 一律 PORT=3001（绑 [::1]），3000 及其它端口留给用户；起服务前先查端口占用，绝不 kill / 占用用户在跑的服务，结束后确认子进程真的退出
metadata:
  type: feedback
---

**Agent 需要真浏览器实测 / 起服务时：`PORT=3001 bun run dev`，不要用默认的 3000。**

## 为什么

- 3000 是用户自己习惯起的端口；Agent 一上来 `bun run dev` 会默认抢 3000，与用户的服务冲突，还可能误杀用户的进程。
- 3001 是仓库约定端口：Playwright E2E 复用常驻 dev `localhost:3001`，`/audit` skill 与 ops / e2e 两域记忆也都以它为准。
- Nuxt dev 绑定 `[::1]`：`http://localhost:3001` 可达，`127.0.0.1:3001` 未必通。

## 怎么做

- 起服务前先看端口占用：`Get-NetTCPConnection -LocalPort 3000,3001 -State Listen`；有服务就复用（浏览器 / E2E 直接访问它），**绝不 kill 或占用已占用的端口**。
- PowerShell 起：`$env:PORT="3001"; bun run dev`；bash / Git Bash：`PORT=3001 bun run dev`。启动输出里的「Local:」才是实际端口，以它为准。
- 收尾时确认 node 子进程真的退出：对 `bun run dev` 的 PowerShell 包装按 Ctrl+C 可能只杀包装、留下 node 子进程继续占端口；要清只能按 PID 且先核对进程确是自己起的（命令行 / 启动时间），不可按端口盲目 kill。

相关：[[post-change-lint-chain]]；E2E 侧细节见 domains/e2e.md，/audit 流程见 domains/ops.md
