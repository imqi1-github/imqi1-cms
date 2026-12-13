---
name: desktop-browser-host-uia
description: 桌面助手用 UI Automation 读浏览器地址栏取域名；首个 URL 形态 Edit 即地址栏，跳过 Document 子树；只留主机名并过滤 IP/内网
metadata:
  type: project
---

`desktop/src/activity.ts` 的 Windows 探测脚本在 PowerShell 里拿前台窗口后，用 UI Automation（`AutomationElement.FromHandle` + `ControlViewWalker` BFS）读浏览器地址栏：深度上限 14、跳过 `ControlType.Document` 子树（整页无障碍树很大），遇到的第一个带 URL 形态值的 `ControlType.Edit` 就是地址栏（Chrome 失焦时值是裸域名 `imqi1.com`）。实测 47 个节点、约 70ms。

**Why:** `GetWindowText` 只有网页标题，地址栏不在 Win32 窗口标题里；UIA 是唯一不用装扩展、不用开调试端口的读法。域名比标题更能体现「在浏览什么」。

**How to apply:** 域名清洗在 `activity-rules.ts` 的 `browserHost`：补协议解析、只留 hostname、去 `www.`，跳过非 http(s)、IP 与 `.local/.lan/.internal` 等内网主机；`buildActivity` 拼成 `Browsing · 标题 - 域名`，按 `ACTIVITY_MAX`（80）给标题留预算，标题已含域名时不重复。macOS/Linux 仍只报网页标题。另：PowerShell 5.1 按 ANSI 读无 BOM 的 `.ps1`，脚本里的中文正则会乱码——生产脚本经 `-Command` 传参（UTF-16）不受影响，单独调试写成 `.ps1` 时要注意。

相关：[[owner-status-tray]]、[[desktop-electron-builder-windows]]。
