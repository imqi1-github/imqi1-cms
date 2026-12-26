---
name: incremental-update
description: 补丁式增量更新（跳过 bun run build）：直接改上一次构建产物并让它在线上生效。server 端 Nitro chunk 可本地改完 upload:server --incremental 点传，也可在服务器上就地改；public 端前端 js/css 本地改完 upload:cos 覆盖同名 key（**清空远程目录必须答 y，答 n 会取消整次上传**；未配 CDN 时改走服务器侧）。两种交付：模式 A＝Agent 自己传服务器/COS + 宝塔重启 + 调 admin 接口刷边缘；模式 B＝只产出命令清单交用户执行，不调任何对外动作。**域名/CDN 一律从 .env 与 site.config 推导，不写死**。改动小到不值得整体重建时使用。
---

# /incremental-update — 补丁式增量更新

目标：改动只影响少量产物时，**不跑 `bun run build`**，直接改上一次构建产物并让它在线上生效。**这是对外发布动作，每一步都要先取得用户明确同意。**

## 0. 先定模式（决定 Agent 做多少事）

| 模式 | Agent 做什么 | 刷边缘 | 重启 |
|---|---|---|---|
| **A 全自动** | 本地准备产物 → 传服务器 → 传 COS（有 CDN 时）→ 调宝塔 API 重启 → 调 admin 接口刷边缘 | ✅ 走 API（**仅在配了 CDN 时**） | ✅ 走宝塔 API |
| **B 只给命令** | 产出可复制的命令清单交用户执行 | ❌ 不调（写进清单给用户） | ❌ 不调（写进清单给用户） |

模式 A 会真的改动线上产物并重启生产进程 → 动手前先把「要改哪些产物、会上传什么、会重启」复述给用户确认。

## 1. 先解析配置（**域名、CDN、资产前缀一律从配置推导，不要写死**）

不同部署的域名不一样，也有人根本没配 CDN ⇒ 动手前先把下面这几个值算出来，后面所有命令都用变量：

```bash
cd "$(git rev-parse --show-toplevel)" || exit 1
read_cfg() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2- | tr -d '"' | tr -d '\r' | sed 's/[[:space:]]*$//'; }
SITE="https://$(read_cfg DEPLOY_SITE_DOMAIN)"                                  # 站点主域名
CDN_DOMAIN="$(read_cfg DEPLOY_CDN_DOMAIN)"                                   # .env 里的 CDN 域名（nginx 侧用）
CDN_ROOT="$(bun -e 'import { siteConfig } from "./site.config"; console.log((siteConfig.site.cdnUrl||"").replace(/\/+$/,""))')"  # CDN 根（构建期真正写进 HTML 的）
HASH="$(node -pe 'try{JSON.parse(require("fs").readFileSync(".output/build-hash.json","utf8")).hash}catch(e){""}')"             # 上一次构建的 hash
if [ -n "$CDN_ROOT" ]; then ASSET_BASE="$CDN_ROOT/static/$HASH/"; else ASSET_BASE="$SITE/"; fi   # 资产 URL 前缀
echo "站点=$SITE"; echo "CDN=${CDN_ROOT:-未配置}"; echo "资产前缀=$ASSET_BASE"; echo "buildHash=$HASH"
```

口径与 `nuxt.config.ts` 一致：

- **有没有 CDN** = `site.config.ts` 的 `site.cdnUrl` 非空且以 `http` 开头（同 `hasCdn`）——**以它为准**，那是构建期写进 HTML 的值；`.env` 的 `DEPLOY_CDN_DOMAIN` 只是 nginx 侧域名，两者不一致时提醒用户。
- **有 CDN**：资产在 `<CDN_ROOT>/static/<buildHash>/…`；**无 CDN**：资产在主域名根路径 `<SITE>/…`（**没有** `/static/<hash>/` 前缀，`buildHashDir` 只在有 CDN 时才拼）。
- `buildHash` 从 `.output/build-hash.json` 读，**别手拼**；文件缺失 ⇒ 先确认线上跑的是哪一份构建，别猜。
- 任一项拿不到（`.env` 缺 `DEPLOY_SITE_DOMAIN`、`site.config` 读不出来）→ **停下来问用户**，不要用示例域名凑。

## 2. 先判定能不能走补丁路径

| 改动位置 | 能补丁 | 说明 |
|---|---|---|
| `server/api/**`、`server/utils/**`、`server/plugins/**` | ✅ | 只影响 Nitro 端，build hash 不变 |
| `server/**` 且改了 util 的**导出面**（改名/改签名） | ⚠️ | 别名映射变了，引用它的所有路由 chunk 的 `import { e as xxx }` 都要跟着改 → **只改函数体，不动 `export { … }` 行** |
| `app/**`（前端 js/css） | ✅ | 走 public 端补丁，见 §4.2 的限制 |
| `shared/**` | ❌ | app 与 nitro 各内联一份 → 两端都变，只能重建 |
| `nuxt.config.ts` / `site.config.ts` / `package.json` / `prisma/**` | ❌ | 构建期配置 / 依赖 / DB 结构，只能重建 |
| 新增文件、新增路由、新增依赖 | ❌ | 产物结构变了，只能重建 |

> 判不准就重建：`bun run build` + `/deploy` 永远是对的兜底。

## 3. 产物地图（先确认线上跑的是哪一份）

**server 端** `.output/server/`（上传到 `SERVER_UPLOAD_DIR`）：

| 路径 | 内容 |
|---|---|
| `index.mjs` | 入口，只 import `chunks/_/nitro.mjs` |
| `chunks/_/nitro.mjs` | 共享 util 大包，导出全是混淆别名：`export { getClientIp as a2, getCookie as N, … }` |
| `chunks/_/<util>.mjs` | **一个 util 一个文件**（如 `csrf.mjs`），尾部 `export { ensureCsrfToken as e, validateCsrfToken as v }` |
| `chunks/routes/api/**.mjs` | **每个路由 handler 一个文件，文件名稳定、无内容 hash** |
| `sw.js`、`robots.txt` | postbuild 从 public 拷进来，nginx 从源站根提供 |

**public 端** `.output/public/`：

| 路径 | 内容 |
|---|---|
| `Bxxxx.js` / `*.css` | 前端 chunk，**文件名是内容 hash**，无 sourcemap；每个还有同名 `.br` / `.gz` 预压缩变体 |
| `builds/` | 懒加载元数据 |
| `sw.js`、`manifest.webmanifest` | 静态入口，回源提供 |
| `imgs/ icons/ fonts/ emojis/ skills/` | 静态资源，**在 CDN 根目录**，键路径与 `static/<hash>/` 不同 → `upload:cos` 传不了（它的前缀恒为 `static/<hash>/`），需另走途径 |

## 4. 打补丁

### 4.1 server 端

**定位**（源码路径 → 产物路径）：

- `server/api/foo.get.ts` → `chunks/routes/api/foo.get.mjs`
- `server/utils/bar.ts` → `chunks/_/bar.mjs`
- 不确定就 `ls .output/server/chunks/routes/api/ | grep foo`

**两种落地方式**（先改本地再上传，或直接给能在服务器上跑的补丁代码，两者都行）：

- **方式一：本地改 + 点传**（要求本地 `.output/server` 与线上**同一份构建**，否则别名对不上）
- **方式二：服务器上就地改**（版本天然对齐，**推荐**）

**产物里的坑**：

- 中文是 `\uXXXX` 转义；变量名可能带 `_count2` 之类后缀 → **定位靠 grep 特征串，不能照抄源码**
- 别名（`e`/`a2`/`N`…）**每次 build 都会变** → 跨构建的补丁不可移植
- util chunk 的 `export { X as e }` 行**不要动** → 动了所有引用方的 import 都得跟着改

**本地改的流程**：

```bash
F=.output/server/chunks/routes/api/foo.get.mjs
cp "$F" "$F.bak"                                   # 备份
grep -c "旧特征串" "$F"                            # 前置守卫：必须 > 0，否则停
# 打补丁（改这一段产物代码）
node --check "$F"                                  # 只查语法，**不解析导入** → 别名错了首次请求才炸
```

**服务器上就地改的流程**（方式二的交付物）：

```bash
ssh root@"$SERVER_HOST"
cd "$SERVER_UPLOAD_DIR"
F=chunks/routes/api/foo.get.mjs
cp "$F" "$F.bak-$(date +%Y%m%d-%H%M%S)"            # 备份
grep -c "旧特征串" "$F"                            # 前置守卫：必须 > 0，否则停
# 打补丁（sed / python 改这一段产物代码）
node --check "$F"                                  # 只查语法
```

### 4.2 public 端（前端 js/css）

**定位**：没有 sourcemap → 靠特征串 grep 找目标 chunk：

```bash
grep -rl "特征串" .output/public/*.js
```

**限制与做法**：

- 文件名是内容 hash → **只能同名覆盖，不能改名**（HTML/SSR 引用的是这个文件名，改名就断了）
- 改完 `.js` 要**同步重生成 `.br` / `.gz`**（否则带 br/gzip 的请求拿到的是旧压缩内容）：

```bash
node -e 'const fs=require("fs"),z=require("zlib");const f=process.argv[1];const b=fs.readFileSync(f);fs.writeFileSync(f+".br",z.brotliCompressSync(b));fs.writeFileSync(f+".gz",z.gzipSync(b,{level:9}));' Bxxxx.js
```

- ⚠️ **老访客拿不到新内容**：PWA 对 `/\.(?:css|js|mjs)$/` 是 `CacheFirst`（cacheName `static-resources`，maxAge 1 年）→ 浏览器 CacheStorage 命中旧文件。**验证必须用无痕窗口 / 清 Service Worker 缓存**，否则会误判「补丁没生效」
- 静态资源目录（`imgs/` 等）在 CDN 根目录，不在 `static/<hash>/` → `upload:cos` 传不了，见 §3 备注

## 5. 上传

```bash
# server 端：按远端清单的 sha256 跳过未变文件，只传变化的 chunk
bun run upload:server -- --incremental
```

- **先看输出**：「跳过 N 个未变文件，待上传 M 个」。若 M 很大（几十上百）→ **本地 `.output/server` 与线上不是同一份构建** → 别用点传，改走 §4.1 方式二（服务器上就地改）
- 首次部署 / `runtime-assets`（`qqwry.ipdb` 等）有更新时加 `-- --node-modules`（默认跳过 `node_modules` 与 `runtime-assets`）

```bash
# public 端（有 CDN 时）：覆盖同名 key
printf 'y\n' | bun run upload:cos
```

- ⚠️ **必须答 `y`**：目标前缀已有文件时答 `n` → 脚本 `main()` **取消整次上传**（exit 0「上传已取消」）
- `y` 的范围 = `static/<hash>/`（本次构建目录，清完随即重传），不是全站；未配 CDN 时前缀为空 → 守卫拒清并退出
- **无 CDN 时不走 COS**：这时 `upload:cos` 的键路径（`static/<hash>/…`）没人请求 ⇒ public 端补丁改为传到**服务器**：把改好的文件放到 Nitro 能找到的 public 目录（`getPublicDir()` 依次找 server 目录同级的 `public/`、`<上级>/.output/public`、cwd 下的 `.output/public` 或 `public/`），或在服务器上就地改
- COS 只能从本地上传（没有「在 COS 上跑补丁」这条路）

## 6. 生效

**server 端必须重启**：路由 chunk 是**懒加载**（`chunks/_/nitro.mjs` 里 `const _lazy_X = () => import('../routes/api/foo.get.mjs')`）+ 进程内 ESM 模块注册表缓存 → 已加载过的路由不会热替换。

```bash
bun run restart:server        # 宝塔 API（模式 A）；模式 B 把这条写进给用户的清单
```

**public 端**：覆盖同名 key 后，边缘缓存里还是旧文件 → 要刷边缘（§7，**仅在配了 CDN 时**）。若补丁改的是**会进 HTML/接口响应**的内容，还要清源站缓存（内容页源站 TTL 6h），否则边缘回源命中旧缓存回 304 → 旧内容复活。

## 7. 刷边缘（**仅模式 A 且配了 CDN**；模式 B 写进清单让用户自己刷）

调站点自己的 admin 接口（服务端持 EdgeOne 凭据，本地 `.env` 通常没有 `EDGEONE_*`）。**用 §1 解析出来的 `$SITE`，不要写死域名**：

```bash
JAR=$(mktemp)
# ① 取 CSRF（同时种下 csrf_token cookie）
TOKEN=$(curl -s -c "$JAR" -b "$JAR" "$SITE/api/csrf/token" | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).data.token')
# ② 登录（返回 pending2FA 说明站主开了 2FA → 自动化登录走不通，改用浏览器里复制 session cookie）
curl -s -c "$JAR" -b "$JAR" -X POST "$SITE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"csrfToken\":\"$TOKEN\",\"username\":\"$ADMIN_USER\",\"password\":\"$ADMIN_PASS\"}"
# ③ 刷新指定 URL（精确 URL 必须带协议；资产 URL = $ASSET_BASE + 文件名）
curl -s -c "$JAR" -b "$JAR" -X POST "$SITE/api/admin/cache/cdn-purge" -H 'Content-Type: application/json' \
  -d "{\"csrfToken\":\"$TOKEN\",\"action\":\"urls\",\"urls\":[\"${ASSET_BASE}Bxxxx.js\"]}"
```

- `action=urls` 精确 URL / `action=routes` 路由族 / `action=all` 全站页面；一次最多 500 个目标
- **静态资源的边缘 TTL 很长**（控制台可设 1 年）→ 覆盖上传后不刷边缘，客户端长期拿旧文件
- **未配 CDN 时没有边缘层** → 跳过本步；只需重启 + （若改的是渲染内容）清源站缓存
- 模式 B：把「在 EdgeOne 控制台刷新 `${ASSET_BASE}Bxxxx.js`」写进给用户的清单

## 8. 验证

- **server 端**：`curl` 实测被补丁的接口（别名错了是**首次请求**才炸，懒加载 500 → 必须真打一次）
- **public 端**：无痕窗口或先清 Service Worker 缓存再看；顺带确认 `.br`/`.gz` 也更新了
- 看响应头 `EO-Cache-Status`（HIT/MISS）与 `Age` 判断边缘是否已刷新

## 9. 纪律

- **补丁期间禁止 `bun run build`** —— 会重写 `.output` 丢掉补丁，且换 build hash ⇒ 静态资源前缀失效
- **补丁是权宜**：源码才是真相。补丁必须同步回源码（下次发版会以源码为准覆盖掉补丁）
- 别名跨构建不通用 → 补丁只在「当前这份产物」上有效
- 补丁不要改 util 的 `export { … }` 行；不要新增文件 / 路由 / 依赖
- 交付时说明：改了哪些产物、线上是否已重启、边缘是否已刷、源码是否已同步回填、用的哪个域名/CDN 前缀
