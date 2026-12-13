---
name: incremental-server-upload-sha256
description: upload:server --incremental 不能只比文件大小；Nitro 路由 chunk 名字稳定，漏传会导致线上 405/500，现改用远端 sha256 清单
metadata:
  type: project
---

**size-only 增量曾把生产搞挂**：Nitro 的 `chunks/routes/**`、`chunks/_/**` 是**稳定文件名**（不带 content hash），只有 `chunks/build/**` 带 hash。按「远端大小一致就跳过」上传后，旧的路由模块与新 `nitro.mjs` 不配套 ⇒ 全站 HTML 路由 405 `HTTP method is not allowed`、`/api/site` 500。补救只能全量重传 + 重启。

**现行 `scripts/upload-server.ts --incremental`**：

- 远端 `<remoteDir>/.upload-manifest.json` 存 `{version:1, files:{相对路径: sha256}}`；只有本地哈希与清单一致才跳过。
- 清单缺失/损坏 → 全量上传；上传失败的文件保留旧哈希（或省略），下次仍会重传。
- 首次改用哈希清单时会全量传一次并写清单，之后 server-only 热修才真正只传变化文件。
- 清单文件放在 server 产物根目录，不在 `public`/静态路由下，不会被访问到。

验证方式：连续跑两次 `--incremental`，第二次应为「跳过 N 个未变文件，待上传 0 个」。

相关：[[hotfix-targeted-chunk-upload]]、[[build-hash-nitro-path]]
