---
name: realtime-ws-dev-proxy-econnreset
description: WebSocket 并发压测只在 Nuxt dev 代理层抛 read ECONNRESET，生产 node-server 1000 连接稳定
metadata:
  type: project
---

`/api/realtime` 在 Nuxt dev 下突发建连约 200 条会触发 `[unhandledRejection] read ECONNRESET`（来自 nitropack `DevServer.handleUpgrade` 的裸 promise，Nuxt CLI 只打印并可能重启 dev），栈里没有业务 handler 帧；生产 `node .output/server/index.mjs` 用 1000 条连接实测：快照 515ms 全部返回、总数广播 864ms、1000 个 ping 全 pong、断开后归零，进程无任何 unhandledRejection。

**Why:** 该错误是 Nitro dev 的 worker 升级代理没接住 socket reset，不代表业务代码或生产会崩；生产由 `trapUnhandledNodeErrors` 只记日志。

**How to apply:** 验证 WebSocket 并发稳定性要用生产构建（`bun run build` + `node .output/server/index.mjs`），别拿 dev 的 ECONNRESET 当回归；压测脚本用不同 `x-forwarded-for` 规避每 IP 60 条/分钟的连接上限。相关 [[nuxt-ssr-api-bundle-singleton-memory-session]]。
