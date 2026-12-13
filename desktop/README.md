# imqi1 桌面助手（托盘）

站点配套的桌面小工具：常驻系统托盘，定时把站主状态上报到网站，网站左下角小卡实时展示。源码即本目录，需要自行编译安装。

## 功能

- 托盘静默运行，关闭面板只收起，不退出；托盘图标右下角带状态徽标（在线绿点、忙碌红色禁止符、离开黄点、隐身/离线灰点）
- 自动识别前台应用（进程名 + 窗口标题 + 可执行文件路径），空闲 10 分钟自动显示「离开」
- 浏览器显示网页标题；Steam/Epic/GOG 等游戏库里的游戏显示具体游戏名；PCL/HMCL/Prism 等 Minecraft 启动器归类为 Gaming
- Windows 下音乐类应用播放时显示歌曲名与歌手（系统媒体会话 SMTC，仅 `Playing` 状态）
- 手动覆盖：托盘菜单或面板里选状态 / 活动
- 退出时上报离线；可选开机自启
- 设备令牌经系统钥匙串（Electron `safeStorage`）加密后落盘

## 编译与安装

要求 Node.js 20+，本目录独立于主仓库依赖，使用 npm 安装（Electron 需要 postinstall 下载运行时）：

```bash
cd desktop
npm install

# 开发运行（编译 TypeScript 后启动 Electron）
npm run dev

# 打包安装程序：Windows 输出 release/ 下的 NSIS 安装包
npm run dist
```

`npm run dist` 首次会下载 electron-builder 需要的平台工具，耗时较长。产物在 `desktop/release/`，已被 gitignore。

## 首次配置

1. 在网站的 `.env` 里设置 `OWNER_AGENT_TOKEN=<长随机串>`（可用 `openssl rand -hex 32` 生成），重启服务。
2. 启动桌面助手（首次没有令牌会自动弹出设置页）。
3. 填写网站地址（默认 `https://imqi1.com`）、粘贴同一个令牌，保存并点「测试连接」。
4. 托盘菜单可设置「开机自启」、切换状态/活动、打开网站后台。

## 状态如何决定

| 情况 | 上报 |
| --- | --- |
| 默认（自动识别） | `online` + 前台应用归类 + 详细活动，如 `Coding · main.ts - Visual Studio Code` |
| 浏览器 | 详细活动为网页标题（已去掉 ` - Google Chrome` 等后缀），如 `Browsing · GitHub - imqi1` |
| Steam/Epic 等库内游戏 | 详细活动为窗口标题里的游戏名；标题为空时读 Steam 清单/安装目录，如 `Gaming · ELDEN RING` |
| Windows 音乐播放 | 详细活动为 `歌曲 - 歌手`，如 `Musicing · 暖色胶片 - 千月兔`（仅播放中） |
| 关闭「显示详细活动」 | `online` + 仅应用归类，如 `Coding`、`Browsing`（托盘菜单或设置页切换，默认开启） |
| 系统空闲 ≥10 分钟 | `away` + `Away` |
| 多项活动 | 手动多选或输入，用 ` + ` 连接，如 `Coding + Musicing` |
| 托盘/面板手动设置 | 按手动状态与活动上报，`activitySource = manual` |
| 网站后台保存状态 | 助手在下一次心跳采纳为手动，直到托盘里点「恢复自动识别」 |
| 退出助手 | 上报 `offline` |

自动识别按平台读取前台应用名：Windows 用 PowerShell，macOS 用 `osascript`（首次可能需在「辅助功能」里授权），Linux 用 `xdotool`（需自行安装）。读取失败时退化为 `At Desk`，不影响心跳。

## 数据与安全

- 配置保存在 Electron 的 `userData` 目录（Windows 为 `%APPDATA%/imqi1-owner-tray/config.json`）。
- 令牌只用于 `/api/agent/*`（Bearer 鉴权），与浏览器后台登录互不影响；服务端改 `OWNER_AGENT_TOKEN` 并重启后旧令牌立即失效。
- 站主状态存在服务进程内存，不写数据库；服务重启后助手 15 秒内会重新心跳。
- 默认会把前台窗口标题、网页标题、歌曲名显示到公开状态里；可在托盘菜单或设置页关闭「显示详细活动」。密码管理器（1Password/Bitwarden/KeePass 等）的标题始终不上报。
- macOS 菜单栏保持单色模板图标，不叠加状态徽标；音乐名暂只支持 Windows。

## 开发说明

- `src/main.ts`：托盘、心跳、IPC，以及托盘状态徽标。
- `src/activity.ts`：前台应用与空闲检测。
- `src/activity-rules.ts`：**扩展点**——进程名/游戏目录/浏览器后缀 → 活动分类的规则表；新增应用优先只改这里。
- `src/media.ts`：Windows SMTC 当前歌曲查询。
- `src/api.ts`：`/api/agent/*` 客户端。
- `src/renderer/`：原生 HTML/CSS/JS 面板，由 preload 暴露的 `window.ownerAgent` 与主进程通信。
- 修改后 `npm run build` 会重新编译主进程与 preload；渲染层无需构建。
