---
name: bt-api-ip-whitelist-dynamic
description: 宝塔 API 报「IP校验失败」是动态公网 IP 变了：改 /www/server/panel/config/api.json 的 limit_addr，IPv4+IPv6 都要加
metadata:
  type: project
---

部署 `restart:server` 报 `IP校验失败,您的访问IP为[...]`：本机动态公网 IP 变了，白名单里还是旧 IP（同网段不代表同 IP）。宝塔每次 API 调用都实时读 `/www/server/panel/config/api.json` 的 `limit_addr`，改文件即生效、无需重启面板；改前先备份。

**Why:** 不通过面板 UI 也能补白名单，否则部署会卡在最后的重启步骤。

**How to apply:** SSH 把当前 IP 追加进 `limit_addr`（Node fetch 可能走 IPv6，IPv4/IPv6 都要加，旧条目可留）→ 重跑 `bun run restart:server`。别在未加 IP 时反复重试：连续 20 次失败会封 1 小时。
