---
name: desktop-electron-builder-windows
description: 桌面助手 Windows 打包：winCodeSign 符号链接失败要预置 rcedit；signAndEditExecutable=false 会连图标一起跳过；图标源是站点书本 SVG
metadata:
  type: project
---

桌面助手（`desktop/`）Windows 打包（electron-builder 25 + Electron 33）：

- **winCodeSign 解压失败**（无法为 darwin dylib 建符号链接）⇒ 不要改成 `signAndEditExecutable: false`——它会同时跳过 exe 的图标/版本信息编辑（装完还是 Electron 默认图标）。正确做法：用 `desktop/node_modules/7zip-bin/.../7za.exe` 只解出 `rcedit-x64.exe` 到 `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0\`，让 electron-builder 认为缓存已就绪。
- 下载走镜像：`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`、`ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`；npm 11 需 `allowScripts` 放行 electron 的 postinstall。
- **图标**：站点书本标志的源头是 `public/imgs/imqi1.svg`；用 test 里的 Playwright 栅格化为 `desktop/build/icon.png`（512，exe/安装包图标，package.json `build.icon`）与 `desktop/build/tray-32.png`（32，base64 内嵌在 `src/icon.ts` 供托盘使用）。改图后两个都要重新生成。

相关：[[owner-status-tray]]。
