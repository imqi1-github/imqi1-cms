/**
 * 活动识别规则表：新增应用时优先只改这里。
 * 分类名必须是网页端 OwnerStatusWidget 的 ACTIVITY_ICONS 中已有的键。
 */

/** 进程名 → 活动分类（按顺序匹配，先命中先返回） */
export const APP_PATTERNS: Array<[RegExp, string]> = [
  // Minecraft 启动器/运行时：PCL、HMCL、Prism、MultiMC、CurseForge、Modrinth 等
  [
    /pcl2?$|plain ?craft ?launcher|hmcl|prism ?launcher|multimc|atlauncher|gdlauncher|curseforge|modrinth|lunarclient|badlion|minecraft/,
    "Gaming",
  ],
  [
    /code|devenv|idea|webstorm|pycharm|goland|clion|rider|sublime|nvim|vim|emacs|terminal|windowsterminal|wt|powershell|cmd|mintty|bash|zsh/,
    "Coding",
  ],
  [/obsidian|typora|notion|winword|wps|word|onenote|scrivener/, "Writing"],
  [/photoshop|lightroom|figma|illustrator|paint|affinity|snipaste/, "Editing"],
  [/qqmusic|cloudmusic|spotify|foobar|musicbee|apple ?music|netease/, "Musicing"],
  [/wechat|weixin|qq|telegram|discord|slack|whatsapp|feishu|lark|dingtalk/, "Chatting"],
  [/chrome|msedge|firefox|brave|opera|safari|arc|360se|qqbrowser/, "Browsing"],
  [/potplayer|vlc|mpc|bilibili|iqiyi|youtube/, "Watching"],
  [/steam|epicgames|game/, "Gaming"],
];

/** Java 运行时进程：HMCL 等 Java 启动器需要结合窗口标题判断 */
export const JAVA_PROCESS = /^(?:java|javaw)$/;

/** Java 进程窗口标题含这些词时视为 Minecraft 相关 */
export const JAVA_GAME_TITLE = /minecraft|hmcl|plain ?craft ?launcher|prism ?launcher|multimc|atlauncher|gdlauncher/i;

/** 游戏安装目录特征（Steam / Epic / GOG / Riot / EA / Xbox） */
export const GAME_PATH_PATTERNS: RegExp[] = [
  /[\\/]steamapps[\\/]common[\\/]/i,
  /[\\/]epic ?games[\\/]/i,
  /[\\/]gog ?games[\\/]/i,
  /[\\/]riot games[\\/]/i,
  /[\\/](?:ea games|origin games)[\\/]/i,
  /[\\/]xboxgames[\\/]/i,
];

/** 浏览器窗口标题后缀，展示网页时剔除 */
export const BROWSER_TITLE_SUFFIX =
  /\s+[-–—]\s+(?:Google Chrome|Chromium|Microsoft Edge|Mozilla Firefox|Brave|Opera|Vivaldi|Arc|Safari|QQ浏览器|360安全浏览器|360极速浏览器|搜狗高速浏览器)\s*$/i;

/** 密码管理器等敏感窗口即使开启标题也不展示 */
export const SENSITIVE_APP = /1password|bitwarden|keepass|lastpass|dashlane|enpass/;

/** 地址栏值 → 可公开的域名；只留主机名，跳过非 http(s)、IP 与内网主机 */
export function browserHost(url: string | null): string {
  if (!url) return "";
  let parsed: URL;
  try {
    // 地址栏失焦时 Chrome 只显示裸域名，补协议再解析
    parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`);
  } catch {
    return "";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
  const host = parsed.hostname
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
  if (!host.includes(".")) return "";
  if (/^[\d.]+$/.test(host) || host.includes(":")) return "";
  if (/(?:^|\.)(?:local|internal|lan|home|corp|localhost)$/.test(host)) return "";
  return host;
}

/** 进程名 + 窗口标题 + 可执行文件路径 → 活动分类 */
export function mapActivity(appName: string | null, title: string | null, execPath: string | null): string {
  if (!appName) return "At Desk";
  const normalized = appName.toLowerCase().replace(/\.exe$/, "");
  // 安装在游戏库目录下的进程优先视为游戏，避免游戏 exe 名碰巧撞上其他规则
  if (execPath && GAME_PATH_PATTERNS.some(pattern => pattern.test(execPath))) return "Gaming";
  if (JAVA_PROCESS.test(normalized) && title && JAVA_GAME_TITLE.test(title)) return "Gaming";
  for (const [pattern, label] of APP_PATTERNS) {
    if (pattern.test(normalized)) return label;
  }
  return "At Desk";
}

/** 浏览器标题只保留网页标题部分 */
export function cleanBrowserTitle(title: string): string {
  return title.replace(BROWSER_TITLE_SUFFIX, "").trim() || title;
}

/** 从游戏安装路径提取游戏名（窗口标题为空时的兜底） */
export function gameNameFromPath(execPath: string): string | null {
  const patterns = [
    /[\\/]steamapps[\\/]common[\\/]([^\\/]+)/i,
    /[\\/]epic ?games[\\/]([^\\/]+)/i,
    /[\\/]gog ?games[\\/]([^\\/]+)/i,
    /[\\/]riot games[\\/]([^\\/]+)/i,
    /[\\/](?:ea games|origin games)[\\/]([^\\/]+)/i,
    /[\\/]xboxgames[\\/]([^\\/]+)/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(execPath);
    if (match?.[1]) return match[1].replace(/_/g, " ").trim();
  }
  return null;
}
