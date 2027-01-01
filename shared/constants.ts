import { AGREEMENT_ROUTE, GUESTBOOK_ROUTE } from "./special-pages";

/**
 * 全站共享常量（app 包与 nitro 包都能通过 `#shared/constants` 引用）。
 *
 * 放这里的判断标准：**同一个值需要在 ≥2 处出现**，尤其是「前后端各写一份、必须一致」的那种。
 * 只用一次、或已有明确归属模块的（如 shared/city-coords.ts、shared/emoji-categories.ts）不要挪进来。
 */

// ==================== 分页 ====================

/** 页码上限：防超大 skip 拖慢查询（各列表接口统一） */
export const PAGE_MAX = 10000;

/** 前台内容列表（分类 / 标签 / 小程序）每页条数的上限与默认值 */
export const CONTENT_PAGE_SIZE_MAX = 50;
export const CONTENT_PAGE_SIZE_DEFAULT = 12;

/**
 * 评论「加载全部」用的 pageSize：前端 CommentList 的 loadAllComments 直接传它，
 * 后端 /api/comments 也按它钳制上限 —— 两边必须同值，否则前端请求会被静默截断。
 */
export const COMMENT_LOAD_ALL_PAGE_SIZE = 10000;

/** 公开接口 limit 参数上限 */
export const PUBLIC_LIMIT_MAX = 100;

/** 点赞数批量接口单次允许查询的 cid 上限（公开/后台共用） */
export const LIKES_COUNTS_MAX_CIDS = 2000;

/**
 * 后台列表每页条数的上下限：前端「自定义」档与后端 /api/admin/* 的 take 上限共用一个值，
 * 前端放更宽只会拿到「请求 N 实拿 MAX」，页数/页码全跟着错。
 */
export const ADMIN_PAGE_SIZE_MIN = 1;
export const ADMIN_PAGE_SIZE_MAX = 1000;

/** 后台「每页条数」下拉的预设档位（第 4 档「自定义」在 PageSizeSelect 里单独给） */
export const ADMIN_PAGE_SIZE_PRESETS = [10, 20, 50];

/** 钳到合法每页条数；非数字/小于下限一律回退 fallback（而非 1，避免误清空输入就只剩一条） */
export function clampAdminPageSize(value: unknown, fallback = 10): number {
  const size = Math.floor(Number(value));
  if (!Number.isFinite(size) || size < ADMIN_PAGE_SIZE_MIN) return fallback;
  return Math.min(ADMIN_PAGE_SIZE_MAX, size);
}

// ==================== 站点设置默认值 ====================
// 后台可改，这里只是「库里没有这条记录」时的兜底。同一项在服务端三张默认值表
// （server/utils/siteSettings.ts、admin/settings.get.ts、admin/settings/init.post.ts）
// 与后台表单里各出现一次 —— 必须同值，否则「保存一次」就会把默认值改写掉。

export const DEFAULT_COMMENT_AVATAR_SERVICE = "gravatar";
export const DEFAULT_COMMENT_PAGE_SIZE = 10;
/** 评论最大回复层级 */
export const DEFAULT_COMMENT_MAX_LEVEL = 4;
/** 评论发布间隔（秒） */
export const DEFAULT_COMMENT_INTERVAL = 60;
/** 页面带 #comment-锚点进入时，等待评论区异步渲染的重试次数与间隔 */
export const COMMENT_ANCHOR_RETRY_TIMES = 30;
export const COMMENT_ANCHOR_RETRY_INTERVAL_MS = 100;
/** 订阅源缓存刷新间隔（小时） */
export const DEFAULT_FEED_CACHE_INTERVAL = 8;
/** 附件存储位置：local（本地） | cos（腾讯云） */
export const DEFAULT_UPLOAD_LOCATION = "local";
export const DEFAULT_SMTP_PORT = 465;
/** 会话存储方式：memory | redis | file */
export const DEFAULT_SESSION_STORE_TYPE = "file";

// ==================== 长度与大小上限 ====================

/**
 * 上传大小上限：服务端 attachments/upload.post.ts 据此拒收，前端三个上传入口据此提前拦截。
 * 两边必须同值，否则会出现「前端放行、后端 400」或反之。
 */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** 实况照片保留原始 JPEG+MP4 字节，体积通常大于普通图片 */
export const MAX_LIVE_PHOTO_BYTES = 50 * 1024 * 1024;

/** 评论内容长度上限：前端计数、后端 zod、小程序手写校验三处必须同值 */
export const MAX_COMMENT_LENGTH = 5000;

/** 单条更新日志序列化后的字节上限（防单条超大内容压进一次请求） */
export const CHANGELOG_MAX_BYTES = 65535;

/** 搜索结果各分支统一的截断条数 */
export const SEARCH_RESULT_TAKE = 50;

/** 后台仪表盘「最近 / 热门」列表条数 */
export const ADMIN_DASHBOARD_TAKE = 5;

/** 取全量时的兜底 take 上限（防无界全表；真到数千条应改成真分页） */
export const UNBOUNDED_TAKE_FALLBACK = 2000;

// ==================== 接口路径与请求头 ====================

/** 取 CSRF token 的端点（前端每次写操作前都要先取一次） */
export const CSRF_TOKEN_ENDPOINT = "/api/csrf/token";

/**
 * CSRF token 的请求头名：DELETE 从 header 传，POST/PUT 从 body.csrfToken 传
 * （服务端兼容逻辑见 server/utils/admin-handler.ts）。
 */
export const CSRF_HEADER = "x-csrf-token";

// ==================== 缓存 ====================

/** 公开接口的边缘 TTL（秒）：浏览器每次回源验证，边缘缓存 60 秒 */
export const PUBLIC_API_S_MAXAGE = 60;

/** 公开接口的 CDN 缓存头（下发值；边缘实际 TTL 由 server/plugins/cache-control.ts 统一改写） */
export const PUBLIC_CACHE_CONTROL = `public, max-age=0, s-maxage=${PUBLIC_API_S_MAXAGE}`;

/**
 * 走 CDN 边缘缓存的页面（nuxt.config 的 routeRules 与响应头插件共用）。
 * ⚠️ 这些页面的 SSR HTML 必须与登录态无关——边缘缓存的是同一份 HTML 给所有人。
 */
export const CDN_CACHED_ROUTES = [
  "/",
  "/archiving",
  "/category/**",
  "/content/**",
  "/tag/**",
  "/subscribes",
  "/changelogs",
  AGREEMENT_ROUTE,
  "/sitemap",
  "/sitemap.xml",
  "/about",
  "/map",
  "/links",
  GUESTBOOK_ROUTE,
  "/search",
];

/**
 * 搜索页：结果随查询词变化，与其它页面有两处不同，规则单独走（见 nuxt.config 的 "/search"）。
 *
 * - 边缘缓存键含完整 URL（q 进键）⇒ 写库后无法枚举所有 q 精确失效，只能靠 TTL 收敛
 *   （build.searchCacheSeconds，比内容页短得多）。
 * - 源站缓存只在配了 Redis 时挂：文件驱动不支持 TTL，而 q 是自由输入 ⇒ 键空间无界，
 *   挂文件驱动会无限增长磁盘。
 */
export const SEARCH_PAGE_ROUTES = ["/search"];

/**
 * 列表/统计页：内嵌评论数、文章数等「会随评论/文章变动」的聚合数据。
 *
 * 边缘 TTL 短（见 build.listPageCacheSeconds），写库时**不提交边缘刷新**——
 * 靠 TTL 自然过期收敛，把 EdgeOne 刷新额度留给内容页。
 * 源站缓存仍按 build.pageCacheSeconds（长），写库时照旧删对应缓存键。
 *
 * /map 也在这档：它内嵌访客分布（由已发布评论聚合）+ 足迹 + 博客网络，都是易变聚合数据；
 * 且 /map?place=N 的标题依赖地点名（改名后要跟着变）。
 */
export const LIST_PAGE_ROUTES = ["/", "/category/**", "/tag/**", "/archiving", "/about", "/sitemap", "/map"];

/** 内容页：改动频率低、需要长边缘缓存，靠写库后精确 URL 刷新保持新鲜 */
export const CONTENT_PAGE_ROUTES = [
  "/content/**",
  "/subscribes",
  "/changelogs",
  AGREEMENT_ROUTE,
  "/sitemap.xml",
  "/links",
  GUESTBOOK_ROUTE,
];

/**
 * 列表页的边缘目录前缀：结构性变更（文章增删/改分类归属）会让列表页码整体位移，
 * 此时按目录刷一次（覆盖该目录下所有分页变体）。
 * 目录额度只有 50/天，所以只在低频的结构性变更上用，日常保存走「精确刷所在页」。
 */
export const LIST_EDGE_DIRECTORIES = ["/category/**", "/tag/**"];

/** 变化很少的公开接口：加源站缓存（无 Redis 时文件缓存），并由边缘缓存 */
export const PUBLIC_STATIC_API_ROUTES = [
  "/api/categories",
  "/api/tags",
  "/api/site",
  "/api/travels",
  "/api/subscribes",
  "/api/changelogs",
  "/api/blog-network",
];

/** 浏览器必须每次向边缘验证的公开接口（含未进 routeRules 的） */
export const BROWSER_REVALIDATE_API_ROUTES = [
  ...PUBLIC_STATIC_API_ROUTES,
  "/api/home-data",
  "/api/likes/counts",
  "/api/footprint",
  // 搜索结果：边缘按 q 分键缓存（浏览器每次回源验证），源站侧另有 10 分钟的结果缓存
  "/api/search",
];

/** 相关文章接口按 cid 动态取，单独按前缀匹配 */
export const BROWSER_REVALIDATE_API_PREFIXES = ["/api/related-contents/"];

/** 不带 s-maxage 的版本：RSS / sitemap / 二维码等不经 CDN 分层、只由浏览器直接取的响应 */
export const PUBLIC_CACHE_CONTROL_SHORT = "public, max-age=300";

/** 访客分布聚合缓存的键（footprint.get.ts 写入，评论写库时清除） */
export const FOOTPRINT_CACHE_KEY = "custom:footprint";

/** 访客分布（custom:footprint）聚合缓存 TTL（秒）：10 分钟
 *
 * 它是「已发布评论」的派生聚合（IP → 城市 → 去重），每次重算要扫全部评论 + 本地 ipdb 查表，
 * 但没有外部调用（ipdb 是本地二进制）→ 10 分钟一次完全够快，代价可忽略。
 * 这条 TTL 就是访客分布的新鲜度上限（边缘 TTL 再短也不会更新得更早）。
 */
export const FOOTPRINT_CACHE_TTL = 600;

/** 搜索结果缓存 TTL（秒）：与访客分布聚合缓存同值
 *
 * 搜索结果同样是内容的派生视图（contents / metas / comments 的投影），
 * 与访客分布同级：写库后缓存即被清掉，这条 TTL 只是「无人写库时」的最长陈旧时间。
 */
export const SEARCH_CACHE_TTL = FOOTPRINT_CACHE_TTL;

// ==================== User-Agent ====================

/** 小程序代理上游 API（GitHub/Gitee）的 User-Agent：上游按 UA 限流/反爬 */
export const UA_MINI = "imqi1-mini";

/** 第三方冒烟请求的 User-Agent：标识来源便于上游审计 */
export const UA_SMOKE = "imqi1-cms-smoke";

// ==================== 音乐音量 ====================

/**
 * 站内音乐播放器的音量上限（相对 HTMLAudioElement 的 0~1）。
 * 页脚音乐与文章内 APlayer 共用：音量条仍是 0~100%，实际音量 = 条上比例 × 本系数。
 */
export const MUSIC_MAX_VOLUME = 0.3;

/** 页脚跑马灯（音乐胶囊 / 站主状态）共用：匀速滚动线速度与单圈时长上下限 */
export const MARQUEE_SPEED_PX_PER_SEC = 36;
export const MARQUEE_MIN_CYCLE_MS = 8000;
export const MARQUEE_MAX_CYCLE_MS = 24_000;

/** 协议相对或绝对 URL（http(s):// 或 //）：CDN 前缀拼接前先判是否已是绝对地址 */
export const ABSOLUTE_URL_RE = /^(https?:)?\/\//i;

// ==================== 测试 fixture ====================
// 同一字面量在多处测试内重复出现时，提到这里避免散落硬编码（换标识时一处改完）。
// 与生产 site.config.ts 的值可以不一致——测试就是要「不依赖生产配置」。

/** sitemap 真 DB 集成测的 siteUrl fixture：跨环境/CI 不依赖生产 imqi1.com */
export const TEST_SITE_URL = "https://imqi1.test";

/** TOTP issuer fixture：扫除测试内多处硬编码 "imqi1" 字符串 */

/** 站点设置的 Nuxt useState 键：SSR 插件预填与客户端 composable 读取必须同名 */
export const SITE_STATE_KEYS = { settings: "site:settings", buildHash: "site:buildHash", miniQrEnabled: "site:miniQrEnabled" } as const;

// —— 接口路径（客户端请求与服务端中间件/路由对照）
export const AUTH_VERIFY_ENDPOINT = "/api/auth/verify";
export const MINI_API_PREFIX = "/api/mini";
export const AGENT_API_PREFIX = "/api/agent";

/** 评论锚点：URL hash 里评论 ID 的前缀，前后端拼接/解析共用 */
export const COMMENT_ANCHOR_PREFIX = "#comment-";

/** 无分类文章在 URL 里的分类段 */
export const UNCATEGORIZED_SLUG = "uncategorized";

/** 搜索结果缓存键前缀（完整键 = 前缀 + q + type） */
export const SEARCH_CACHE_KEY_PREFIX = "search:";

/** 归 CDN 根目录（不带构建 hash）的静态目录：routeRules 301、COS 上传、sw.js 改写、nginx 重定向共用 */
export const CDN_ROOT_STATIC_DIRS = ["emojis", "fonts", "icons", "imgs", "skills"] as const;

/** 禁止缓存的 Cache-Control：公开接口 / 私有接口两档 */
export const NO_STORE_CACHE_CONTROL = "no-store, no-cache, must-revalidate";
export const PRIVATE_NO_STORE_CACHE_CONTROL = "private, no-store, max-age=0";

/** 短缓存档（秒）：浏览器与边缘同值，routeRules 与接口响应头共用 */
export const PUBLIC_SHORT_CACHE_SECONDS = 300;

/** RSS <link rel="alternate"> 的 type */
export const RSS_LINK_TYPE = "application/rss+xml";

/** 两步验证动态码位数 / 受信设备备注名长度上限 */
export const TOTP_CODE_LENGTH = 6;
export const DEVICE_NAME_MAX_LENGTH = 64;

/** 高德底图样式与 complete 兜底时长（地图组件与后台坐标选择器共用） */
export const AMAP_MAP_STYLE_DARK = "amap://styles/dark";
export const AMAP_MAP_STYLE_LIGHT = "amap://styles/whitesmoke";
export const AMAP_COMPLETE_FALLBACK_MS = 3000;

/** 单程滚动占整个跑马灯周期的比例（keyframes 20%→50% / 70%→100%） */
export const MARQUEE_TRAVEL_RATIO = 0.3;
export function marqueeCycleMs(distance: number): number {
  const cycle = Math.round((distance / MARQUEE_SPEED_PX_PER_SEC / MARQUEE_TRAVEL_RATIO) * 1000);
  return Math.min(MARQUEE_MAX_CYCLE_MS, Math.max(MARQUEE_MIN_CYCLE_MS, cycle));
}

export function isAbsoluteUrl(value: string): boolean {
  return ABSOLUTE_URL_RE.test(value);
}

/** 行为型设置默认值（后台表单、读取接口、保存接口三处共用；种子 SQL 另见 init-db.sql） */
export const DEFAULT_COMMENT_MODERATION = false;
export const DEFAULT_MODERATION_API_TYPE = "1";
export const DEFAULT_EMAIL_PUSH_TYPE = "none";
export const DEFAULT_SMTP_SECURE_MODE = "tls";
export const DEFAULT_NOTIFY_ERROR = false;
export const DEFAULT_NOTIFY_COMMENT = false;
export const DEFAULT_NOTIFY_LINK_APPLY = false;
/** 两步验证 otpauth URI 里的 issuer（验证器 App 显示的站点名） */
export const TOTP_ISSUER = "imqi1";
export const TEST_TOTP_ISSUER = TOTP_ISSUER;

// ==================== 站主状态 / 桌面助手 ====================

/** 站主状态；invisible 表示托盘在线但对网站隐身，offline 表示已退出 */
export const OWNER_STATES = ["online", "busy", "away", "invisible", "offline"] as const;
export type OwnerState = (typeof OWNER_STATES)[number];

/** 状态来源：auto 由托盘读取前台应用，manual 为站主手动指定 */
export const OWNER_ACTIVITY_SOURCES = ["auto", "manual"] as const;
export type OwnerActivitySource = (typeof OWNER_ACTIVITY_SOURCES)[number];

export const OWNER_STATE_LABELS: Record<OwnerState, string> = {
  online: "在线",
  busy: "忙碌",
  away: "离开",
  invisible: "隐身",
  offline: "离线",
};

/** 托盘活动快捷项（英文动名词，可多选，用 " + " 连接）；站主也可输入自定义文字 */
export const OWNER_ACTIVITY_PRESETS = [
  "Coding",
  "Writing",
  "Editing",
  "Musicing",
  "Chatting",
  "Browsing",
  "Watching",
  "Gaming",
  "Resting",
] as const;

/** 心跳超过该时长未更新即视为离线（托盘每 15 秒心跳一次） */
export const OWNER_ONLINE_TTL_MS = 60_000;

export const OWNER_ACTIVITY_MAX_LENGTH = 80;

/** 桌面助手固定 Bearer 令牌的环境变量名（不落库，重启后保持不变） */
export const OWNER_AGENT_TOKEN_ENV = "OWNER_AGENT_TOKEN";

// ==================== 错误码 ====================

/** Prisma「记录不存在」错误码：并发删除竞态下映射为 404（判定见 server/utils/prisma.ts） */
export const PRISMA_NOT_FOUND_CODE = "P2025";

// ==================== 日志格式 ====================

/**
 * 日志分类 → 中文标签（用于 {tag} 占位 + file 行内容）。
 * 目录名仍用英文 category（避免中文路径在 windows/工具链兼容问题），
 * 行内标签用中文让现场可读性更高。
 * 行格式本身（LOG_LINE_FORMAT）已迁至 site.config.ts 的 logs.lineFormat；
 * 这里的键同时是 logs.categories 的合法键与 MCP get_recent_logs 的类别白名单。
 */
export const LOG_TAG_LABELS: Record<string, string> = {
  access: "访问",
  audit: "审计",
  auth: "认证",
  external: "外部",
  cache: "缓存",
  ratelimit: "限流",
  cron: "任务",
  monitor: "监控",
  app: "应用",
};

// ==================== ISR 缓存失效路由 ====================
// 传给 invalidateContentCaches({ routes })：按「本次改了什么 → 影响哪些页面」决定清哪些。
// 原先每组都在各接口里手抄一遍（40 处），改一处漏一处就会出现「改了数据前台还是旧的」。
// 路径是 Nitro 路由匹配串，`/**` 表示该前缀下全部页面。

/** 友链变更（含前台申请）→ 友链页 + 博客网络地图（/map 也含友链） */
export const LINKS_CACHE_ROUTES = ["/links", "/map"];

/** 订阅源变更 → 首页（订阅卡片）+ 订阅页 + /map */
export const SUBSCRIBE_CACHE_ROUTES = ["/", "/subscribes", "/map"];

/** 更新日志变更 → 首页 + 更新日志页 */
export const CHANGELOG_CACHE_ROUTES = ["/", "/changelogs"];

/** 评论变更 → 只影响内嵌评论数的列表/统计页（首页 + 分类/标签列表 + 关于 + 站点地图）
 *
 * 这些页面的边缘 TTL 短（build.listPageCacheSeconds），写库时清掉源站缓存键即可，
 * **不提交边缘刷新**（否则每次评论都要刷这几个固定 URL，额度白烧）。
 * 文章详情页不在此列：它的评论列表是客户端实时拉 /api/comments（该接口无缓存头，
 * 边缘不缓存），SSR 里不内嵌评论数。
 * 归档页不在此列：它渲染的是 like_num（点赞数）而非评论数。 */
export const COMMENT_CACHE_ROUTES = ["/", "/category/**", "/tag/**", "/about", "/sitemap"];

/** 点赞变更 → 内嵌点赞数的页面（首页 + 分类/标签列表 + 归档）
 *
 * 文章页的 likeCount 由点赞接口单独精确刷新（sourcePaths + edgePaths），这里只管列表页。
 * 关于页与站点地图不显示点赞数（前者统计项无点赞、后者只列最近评论）→ 不在列。 */
export const LIKES_CACHE_ROUTES = ["/", "/category/**", "/tag/**", "/archiving"];

/** 文章增删改 → 首页 + 分类/标签列表 + 文章详情 + 归档 + 站点地图 + 独立页面
 * 独立页面（type=1，contents 表里 status=1 的页面）共用此接口增删改，
 * 但渲染到独立路径（/agreement、/messages…），必须把它们列出来才会失效 ISR。
 * 新增独立页面时也要同步加到这里，否则 ISR 缓存永远不失效。
 * /sitemap.xml 是内容页（文章增删改要改它），不能跟 /sitemap 一起按列表页跳过。 */
export const CONTENT_CACHE_ROUTES = [
  "/",
  "/category/**",
  "/tag/**",
  "/archiving",
  "/content/**",
  "/sitemap",
  "/sitemap.xml",
  "/about",
  AGREEMENT_ROUTE,
  GUESTBOOK_ROUTE,
];

/** 分类变更 → 首页 + 分类列表 + 文章详情 + 归档 + 站点地图（标签不受影响，故不含 /tag/**）
 * 分类 slug 改了会改文章 URL → /sitemap.xml 也要刷新 */
export const CATEGORY_CACHE_ROUTES = ["/", "/category/**", "/content/**", "/archiving", "/sitemap", "/sitemap.xml", "/about"];

/** 标签变更 → 首页 + 标签列表 + 文章详情 + 归档 + 站点地图 */
export const TAG_CACHE_ROUTES = ["/", "/tag/**", "/content/**", "/archiving", "/sitemap", "/about"];

/** 旅行足迹变更 → 首页 + 地图 + 关于页 */
export const TRAVEL_CACHE_ROUTES = ["/", "/map", "/about"];

/** 只影响文章/独立页详情：附件/用户资料变更（列表页不展示这些字段） */
export const CONTENT_DETAIL_CACHE_ROUTES = ["/content/**", AGREEMENT_ROUTE, GUESTBOOK_ROUTE];

/** 回源校验默认头名：EdgeOne 规则引擎「修改 HTTP 回源请求头」注入，源站 nginx 与 Nitro 同名校验 */
export const ORIGIN_VERIFY_DEFAULT_HEADER = "x-eo-origin-auth";

/** 回源校验模式：默认取 site.config，ORIGIN_VERIFY_MODE 有合法值时覆盖 */
export function resolveOriginVerifyMode(configured: "log" | "enforce", rawEnv: string | undefined): "log" | "enforce" {
  const mode = (rawEnv ?? "").trim().toLowerCase();
  return mode === "log" || mode === "enforce" ? mode : configured;
}

/** Nuxt Icon 的服务端图标接口（@nuxt/icon 默认 localApiEndpoint）；referer-check 与回源校验都放行它 */
export const NUXT_ICON_API_PREFIX = "/api/_nuxt_icon";
