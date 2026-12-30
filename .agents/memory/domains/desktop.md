---
name: domain-desktop
description: 站主状态与 /api/agent、Windows 打包、浏览器域名 UIA、TS6 解析模式
metadata:
  type: project
---

# 桌面助手（Electron）

> 何时读：改 `desktop/`、`/api/agent/*`、站主状态前。

## 本域索引

- **站主状态与桌面助手** — 不建表：状态存 Nitro 进程内存；/api/agent 用 .env OWNER_AGENT_TOKEN 且必须豁免 referer；状态 60s 新鲜度 + 手动状态双向联动；状态胶囊在右下页脚音乐胶囊下方（分类只出图标+窗口标题详情，hover 显示「站主状态」）
- **桌面助手 Windows 打包** — winCodeSign 符号链接失败要预置 rcedit，别关 signAndEditExecutable（连图标一起丢）；图标源 public/imgs/imqi1.svg → build/icon.png + 内嵌托盘 PNG
- **浏览器域名靠 UI Automation** — 地址栏在无障碍树里：首个 URL 形态 Edit 即 omnibox，跳过 Document 子树；只留主机名，过滤 IP/内网；macOS/Linux 只报标题
- **TS6 弃用 node10 解析** — TS 6 报 TS5107 ⇒ desktop 用 module node20 + moduleResolution node16（无 node20 解析模式）；esModuleInterop 在 node16+ 已默认 true

## 站主状态与桌面助手

站主状态与桌面助手（2026-12 新增）：**不新增任何数据表**（schema/init-db 已恢复原状），状态保存在 Nitro 进程内存，托盘 15s 心跳补写。

**鉴权**
- `/api/agent/*` 用 `.env` 的 `OWNER_AGENT_TOKEN`（固定 Bearer 令牌，服务端 `timingSafeEqual` 比对），不走 admin session/CSRF——admin 单端登录会互相踢，托盘必须独立。
- `/api/agent/**` 必须在 `server/middleware/referer-check.ts` 放行（托盘无 referer）；`/api/owner/*` 仍走 referer 校验。
- 未配 `OWNER_AGENT_TOKEN` 时 fail-closed 401；后台 status 接口下发 `agentTokenConfigured` 供页面提示。

**状态口径**
- 进程内存单例：服务重启后回到离线，托盘 ≤15s 重新心跳；不可跨多实例共享。
- `last_seen` 60s 内且 state 不是 `invisible/offline` 才算在线；busy/away 仍算在线。
- admin 保存状态写 `activitySource=manual`；托盘下次心跳采纳为手动，直到托盘里点「恢复自动识别」，避免 15s 心跳把手动状态覆盖。
- 桌面端自动识别规则集中在 `desktop/src/activity-rules.ts`（进程名表 + 游戏安装路径 + 浏览器标题后缀）：PCL/HMCL/Prism/MultiMC/CurseForge/Modrinth/Minecraft、Steam/Epic/GOG/Riot/EA/Xbox 库内进程 → Gaming（游戏名取窗口标题，空则读 Steam appmanifest/安装目录）；javaw/java 需窗口标题含 minecraft/HMCL 等才判 Gaming；浏览器详情去掉 ` - Google Chrome` 等后缀显示网页标题；Windows 音乐类应用在 SMTC `Playing` 且会话属于该进程时显示 `歌曲 - 歌手`（`desktop/src/media.ts`，Opened/Paused 不采用）。默认把详细活动附在 ` · ` 后（密码管理器等敏感应用除外，「显示详细活动」可关；标题最多 64 字符，总长不超过服务端 80）；空闲 10 分钟上报 Away；探测失败退化为 At Desk。多项活动用 ` + ` 连接（如 `Coding + Musicing`），站主可在托盘菜单/面板/后台多选。Windows 读窗口标题的 PowerShell 脚本必须先 `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`，否则 PowerShell 5.1 按 ANSI 输出、Node 按 UTF-8 解码 → 中文标题乱码。

**前端**
- 状态胶囊并入 `SiteFooter` 右下悬浮按钮组（`z-9999`），位于音乐胶囊**下方**：彩点（绿=在线/黄=忙碌/灰=离开离线）+ 活动分类**只显示图标**（Coding→代码图标等，` · ` 前分类查 `ACTIVITY_ICONS`）+ 图标后只留详情文字（窗口标题/网页标题/游戏名/歌曲；多项 ` + ` 连接），整段单行**横向跑马灯**（线性匀速、到两端硬停并各停留约 20% 周期，首尾贴边无空白，不截断文字）；解析活动只按**第一个** ` · ` 拆分类与详情，详情里再出现 ` · ` 不会被截断；兜底活动词在前台映射为中文（At Desk→在电脑前 / Away→空闲 / Busy→忙碌，数据仍保留英文）；离线显示「离线 · 最后在线 X前」（接口下发的 `lastSeenAt` 相对时间）；**服务端未配置 `OWNER_AGENT_TOKEN` 时 `/api/owner/status` 的 `data` 为 null，前台整颗胶囊不渲染**；hover 时蓝色覆盖层显示中文「站主状态」（与音乐胶囊同款交互），地图页隐藏；移动端收进右下角展开式按钮组（`isMobileButtonsOpen` 时才显示，同音乐胶囊），收起时不占位。30s 轮询；只展示状态，不含留言入口。接口全部 no-store，不能进 ISR/CDN。

**托盘图标**：按网站最终状态在书本图标右下角叠徽标——在线绿点 / 忙碌红圈白斜杠（禁止符）/ 离开黄点 / 隐身、离线灰点（`desktop/src/icon.ts`，nativeImage 位图合成；macOS 保持单色模板图标不叠徽标）。

相关：[[public-api-explicit-field-whitelist]]、[[admin-write-api-csrf-required]]、[[admin-write-catch-swallow-pattern]]。

## 桌面助手 Windows 打包

桌面助手（`desktop/`）Windows 打包（electron-builder 25 + Electron 33）：

- **winCodeSign 解压失败**（无法为 darwin dylib 建符号链接）⇒ 不要改成 `signAndEditExecutable: false`——它会同时跳过 exe 的图标/版本信息编辑（装完还是 Electron 默认图标）。正确做法：用 `desktop/node_modules/7zip-bin/.../7za.exe` 只解出 `rcedit-x64.exe` 到 `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0\`，让 electron-builder 认为缓存已就绪。
- 下载走镜像：`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`、`ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`；npm 11 需 `allowScripts` 放行 electron 的 postinstall。
- **图标**：站点书本标志的源头是 `public/imgs/imqi1.svg`；用 test 里的 Playwright 栅格化为 `desktop/build/icon.png`（512，exe/安装包图标，package.json `build.icon`）与 `desktop/build/tray-32.png`（32，base64 内嵌在 `src/icon.ts` 供托盘使用）。改图后两个都要重新生成。

相关：`domains/desktop.md` 的「站主状态与桌面助手」。

## 浏览器域名靠 UI Automation

`desktop/src/activity.ts` 的 Windows 探测脚本在 PowerShell 里拿前台窗口后，用 UI Automation（`AutomationElement.FromHandle` + `ControlViewWalker` BFS）读浏览器地址栏：深度上限 14、跳过 `ControlType.Document` 子树（整页无障碍树很大），遇到的第一个带 URL 形态值的 `ControlType.Edit` 就是地址栏（Chrome 失焦时值是裸域名 `imqi1.com`）。实测 47 个节点、约 70ms。

**Why:** `GetWindowText` 只有网页标题，地址栏不在 Win32 窗口标题里；UIA 是唯一不用装扩展、不用开调试端口的读法。域名比标题更能体现「在浏览什么」。

**How to apply:** 域名清洗在 `activity-rules.ts` 的 `browserHost`：补协议解析、只留 hostname、去 `www.`，跳过非 http(s)、IP 与 `.local/.lan/.internal` 等内网主机；`buildActivity` 拼成 `Browsing · 标题 - 域名`，按 `ACTIVITY_MAX`（80）给标题留预算，标题已含域名时不重复。macOS/Linux 仍只报网页标题。另：PowerShell 5.1 按 ANSI 读无 BOM 的 `.ps1`，脚本里的中文正则会乱码——生产脚本经 `-Command` 传参（UTF-16）不受影响，单独调试写成 `.ps1` 时要注意。

相关：`domains/desktop.md` 的「站主状态与桌面助手」、`domains/desktop.md` 的「桌面助手 Windows 打包」。

## TS6 弃用 node10 解析

根 `node_modules/typescript` 已是 **6.0.3**，编辑器（VSCode TS 扩展）用它做诊断：TS 6.0 对 `moduleResolution=node10`/`classic` 报 **TS5107 错误**（TS 7 彻底移除）。弃用清单在 `node_modules/typescript/lib/typescript.js` 的 `checkDeprecations("6.0","7.0")`：还包括 `module: none/amd/umd/system`、`target: ES5`、`alwaysStrict:false`、`esModuleInterop:false`、`allowSyntheticDefaultImports:false`、`outFile`、`baseUrl`、`downlevelIteration`。

**desktop/tsconfig.json 原为 `module: CommonJS` + `moduleResolution: Node`（node10）⇒ 编辑器报错**，2026-12-26 改为：

```jsonc
"target": "ES2022",
"module": "node20",          // Electron 33 = Node 20
"moduleResolution": "node16" // 没有 "node20" 解析模式：只有 classic/node10/node16/nodenext/bundler
```

- `desktop/package.json` 无 `"type": "module"` ⇒ 产物仍是 CommonJS（`require(...)`），Electron 主进程不受影响。
- `esModuleInterop` 在 module 为 node16/18/20/nodenext/preserve 时默认 true（TS 5.9+），TS 6.0 更是无条件默认 true ⇒ 显式写它纯属多余，删掉后产物字节不变。
- **验证要跑两个 TS 版本**：desktop 自带 5.9.3（`cd desktop && bun run build`）与根 6.0.3（编辑器用的那个，`node node_modules/typescript/bin/tsc -p desktop/tsconfig.json --noEmit`）。
- 编辑器 Problems 面板的 config 诊断会**粘住旧值**（改完仍显示 node10）⇒ 以实跑 `tsc --noEmit` 为准，必要时 Restart TS Server / 重载窗口。

相关：[[post-change-lint-chain]]、`domains/desktop.md` 的「站主状态与桌面助手」、`domains/desktop.md` 的「桌面助手 Windows 打包」
