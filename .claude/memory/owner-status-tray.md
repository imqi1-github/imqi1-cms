---
name: owner-status-tray
description: 站主状态/桌面助手：无数据库（状态存进程内存）、.env 固定 Bearer 令牌、状态新鲜度与手动联动、referer 豁免
metadata:
  type: project
---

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
