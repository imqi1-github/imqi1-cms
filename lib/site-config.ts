/**
 * 站点配置类型定义与辅助函数
 *
 * 此文件存放 {@link SiteConfig} 接口与 {@link defineSiteConfig} 类型守卫函数，
 * 供 `site.config.ts` 引用。将类型与实现分离，让 `site.config.ts` 只保留纯配置值。
 *
 * 配置按八个区组织：站点基础设置 / 构建 / 安全 / SEO / 页面 / 功能 / EdgeOne / 日志。
 *
 * @module lib/site-config
 */

/**
 * 站点配置类型定义（八个区）
 *
 * 修改此处字段会同步触发所有引用处的 TypeScript 类型检查。
 */
export interface SiteConfig {
  /** 站点基础设置：站名、域名、站长信息与社交入口 */
  site: SiteBaseConfig;
  /** 构建相关静态配置（由 nuxt.config.ts 读取） */
  build: SiteBuildConfig;
  /** 安全相关静态配置 */
  security: SiteSecurityConfig;
  /** SEO 默认文案、Open Graph / Twitter Card 元数据及各页文案 */
  seo: SiteSeoConfig;
  /** 页面级配置：过渡动画、首页文案、友链页 */
  pages: SitePagesConfig;
  /** 功能开关 */
  features: SiteFeaturesConfig;
  /** EdgeOne 接入（非密钥项；密钥与站点 ID 仍走 .env） */
  edgeone: EdgeOneConfig;
  /** 日志：文件开关、目录、行格式、大小切分、保留清理与分类开关（server/utils/log.ts 消费） */
  logs: SiteLogsConfig;
}

// ==================== 站点基础设置 ====================

/** 站点基础设置 */
export interface SiteBaseConfig {
  /** 站点名称，用作 PWA manifest、SEO og:site_name、邮件署名等兜底值 */
  name: string;
  /** 站点主域名（含协议），用作 canonical URL、og:url 前缀、PWA start_url 等 */
  url: string;
  /** CDN 域名（含协议），用于静态资源 CDN 加速及 CSP 白名单 */
  cdnUrl: string;
  /** 站点根域名（不含协议），用于反向代理与 Referer 校验 */
  rootDomain: string;
  /** 头像路径 */
  avatarPath: string;
  /** 站长显示名（如 "Qi1"） */
  ownerName: string;
}

// ==================== 构建 ====================

/** 构建相关静态配置（由 nuxt.config.ts 读取） */
export interface SiteBuildConfig {
  /** 是否在构建时预压缩静态资源为 brotli（生成 .br 文件，需 Nginx brotli_static on 配合） */
  brotliCompression: boolean;
  /** 是否生成 vite visualizer 体积分析（stats.html）—— 默认 false，仅需排查包体积时打开 */
  statsHtml: boolean;
  /** Redis 连接配置（仅生产构建生效，开发环境恒不启用） */
  redis: RedisBuildConfig;
  /**
   * 源站页面缓存时长（秒）：Nitro routeRules 的 `cache.maxAge`，只决定源站多久重渲染一次。
   *
   * 边缘到期回源验证时，源站缓存还在就只回 304（ETag），不重渲染 ⇒ 这个值放大不增加
   * 边缘侧的旧内容时间，只降低源站渲染频率。边缘新鲜度由 edgeCacheSeconds 决定。
   */
  pageCacheSeconds: number;
  /**
   * 内容页的边缘缓存时长（秒）：文章详情/友链/订阅/更新日志等。
   *
   * 写库后会精确刷新对应 URL；这个 TTL 是「刷新没成功」时的兜底上界（如额度耗尽、CDN 未配）。
   * 边缘到期回源验证命中源站缓存只回 304，所以它可以远小于 pageCacheSeconds。
   */
  edgeCacheSeconds: number;
  /**
   * 列表/统计页的边缘 TTL（秒）：首页/分类/标签/归档/关于/站点地图。
   *
   * 这些页面内嵌评论数等聚合数据，写库后不提交边缘刷新，靠这个短 TTL 自然收敛，
   * 把 EdgeOne 刷新额度留给内容页。源站缓存仍按 pageCacheSeconds（长）。
   */
  listPageCacheSeconds: number;
  /**
   * 搜索页的边缘 TTL（秒）。
   *
   * 搜索结果由查询词决定，边缘缓存键含完整 URL（q 进键）⇒ 写库后无法枚举所有 q 精确失效，
   * 只能靠这个短 TTL 收敛。源站缓存另算（只在启用 Redis 时挂，见 nuxt.config 的 "/search"）。
   */
  searchCacheSeconds: number;
}

/**
 * Redis 构建期配置
 *
 * 由 `nuxt.config.ts` 在打包时读取并烘焙进产物（nitro storage/routeRules 的 ISR 增量缓存 +
 * `runtimeConfig.redis` 的搜索缓存，见 `shared/redis-config.ts`）。**仅生产构建生效**。
 */
export interface RedisBuildConfig {
  /** 是否启用 Redis。置 false（或 host 为空）时不报错降级：页面整页缓存与搜索缓存一并关闭（页面实时 SSR） */
  enabled: boolean;
  /** Redis 主机。本机部署填 127.0.0.1；Docker 部署由构建参数覆盖，改这里对 Docker 无效 */
  host: string;
  /** Redis 端口 */
  port: number;
  /** Redis 数据库序号（0-15） */
  db: number;
}

// ==================== 安全 ====================

/** 安全相关静态配置 */
export interface SiteSecurityConfig {
  /** 允许访问 API 的 Referer 根域名列表 */
  allowedRefererDomains: string[];
  /**
   * 是否启用 CSP（内容安全策略）。仅生产构建（含 nuxi preview）生效：以 HTTP 响应头投递
   * `Content-Security-Policy`。**不用 nonce**（script-src 为 `'unsafe-inline' 'unsafe-eval' 'self' https:`）：
   * 高德运行时 SDK 内部走 javascript: URL，只能靠 'unsafe-inline' 放行，而 CSP3 下 nonce 在场会让
   * 'unsafe-inline' 整体失效。原因与取舍详见 server/utils/csp.ts，投递见 server/plugins/csp.ts。
   * 本地用 `nuxi preview` 验证打包产物时可临时关闭：CSP 会拦截音乐直链、地图第三方等，
   * 干扰功能验证；正式部署应保持开启。
   */
  enableCsp: boolean;
}

// ==================== SEO ====================

/** SEO 默认文案及 Open Graph / Twitter Card 元数据 */
export interface SiteSeoConfig {
  /** 默认 SEO description，页面级可覆盖 */
  description: string;
  /** 默认 SEO keywords，页面级可覆盖 */
  keywords: string;
  /** og:image / twitter:image 图片路径。当前直接复用站点图标 */
  ogImage: string;
  /** og:locale */
  ogLocale: string;
  /** twitter:site 的 @用户名 */
  twitterSite: string;
  /** 各页面 SEO 文案，统一管理避免散落各页面 */
  pages: PageSeo;
}

/** 静态页面的 SEO 配置项 */
export interface PageSeoItem {
  /** SEO description */
  description: string;
  /** SEO keywords */
  keywords: string;
}

/** 动态页面（分类/标签）的 SEO 配置项，根据运行时数据生成文案 */
export interface DynamicPageSeoItem {
  /** 根据名称和可选描述生成 SEO description */
  description: (name: string, desc?: string) => string;
  /** 根据名称和可选描述生成 SEO keywords */
  keywords: (name: string, desc?: string) => string;
}

/** 各页面 SEO 文案集合 */
export interface PageSeo {
  /** 首页 */
  home: PageSeoItem;
  /** 关于页 */
  about: PageSeoItem;
  /** 友情链接页 */
  links: PageSeoItem;
  /** 留言板 */
  messages: PageSeoItem;
  /** 更新日志 */
  changelogs: PageSeoItem;
  /** 站点地图 */
  sitemap: PageSeoItem;
  /** 文章归档 */
  archiving: PageSeoItem;
  /** 我的订阅 */
  subscribes: PageSeoItem;
  /** 搜索 */
  search: PageSeoItem;
  /** 地图中心页（我的足迹 / 访客分布） */
  map: PageSeoItem;
  /** 协议 */
  agreement: PageSeoItem;
  /** 404 页面 */
  notFound: PageSeoItem;
  /** 分类页（动态） */
  category: DynamicPageSeoItem;
  /** 标签页（动态） */
  tag: DynamicPageSeoItem;
}

// ==================== 页面 ====================

/** 页面级配置 */
export interface SitePagesConfig {
  /** 页面过渡动画，供 app.vue 全局淡出/淡入及部分页面的「等待过渡完成」延迟引用 */
  transition: PageTransitionConfig;
  /** 首页自定义公告文案（HTML），作为数据库默认种子值 */
  homeCustomText: string;
  /** 首页联系/入口图标条：模板 v-for 渲染全部条目 */
  homeLinks: HomeLinkItem[];
  /** 关于页「交个朋友」区的外链按钮 */
  aboutLinks: AboutLinksConfig;
  /** 友链页配置 */
  links: LinksConfig;
}

/** 首页联系/入口图标条条目（图标 + 链接，或图标 + 二维码） */
export interface HomeLinkItem {
  /** 名称，同时也是 v-for 的 key 与 popover id 后缀，须唯一 */
  name: string;
  /** 图标 */
  icon: string;
  /** 跳转链接；与 qrcode 二选一 */
  link?: string;
  /** 是否新窗口打开 */
  target?: boolean;
  /** 悬浮展示的二维码图片（如小程序码），设置后该项不作为链接 */
  qrcode?: string;
}

/** 关于页「交个朋友」区的外链 */
export interface AboutLinksConfig {
  /** 邮箱地址（含 mailto: 前缀） */
  email: string;
  /** 个人网站 */
  website: string;
  /** GitHub 主页 */
  github: string;
}

/** 页面过渡动画 */
export interface PageTransitionConfig {
  /** 单次淡出/淡入动画时长（ms）—— app.vue <main> 全局页面过渡的真实时长（JS 与 CSS 共用），
   *  同时作为各页面「onMounted 后等待过渡完成、再启动页面内元素滚动渐入」的统一延迟 */
  fadeDuration: number;
  /** 渐出「向下移动」/渐入「向上移动」的位移幅度（px）。首页因 hero fixed 视差不参与位移，其余页面叠加 */
  translateY: number;
}

/** 友链页配置 */
export interface LinksConfig {
  /** 友链页展示的「本站已加入的博客组织」列表 */
  blogOrganizations: BlogOrganization[];
  /** 本站信息展示用配置 */
  profile: LinksProfile;
}

/** 博客组织条目（友链页展示） */
export interface BlogOrganization {
  /** 组织名称 */
  name: string;
  /** 组织链接 URL */
  url: string;
  /** 组织图标相对路径（如 /imgs/foreverblog.png） */
  icon: string;
}

/** 友链页「本站信息」区块 */
export interface LinksProfile {
  /** 站点名称（可含昵称，如 "ImQi1 / 棋"） */
  siteName: string;
  /** 站点 URL */
  siteUrl: string;
  /** 站点描述文案 */
  siteDescription: string;
  /** 站点头像完整 URL（用于友链页展示等） */
  siteAvatar: string;
}

// ==================== 功能 ====================

/** 功能开关 */
export interface SiteFeaturesConfig {
  /** 是否启用小程序服务端 API（server/api/mini）；关闭后开发/生产都不注册这些路由 */
  miniApi: boolean;
  /** 是否开启小程序评论功能；关闭后小程序端不展示评论区、服务端评论接口也不受理 */
  miniComment: boolean;
  /**
   * 小程序审核模式：开启后 /api/mini/* 只返回一篇固定占位文章，评论一并关闭，
   * 分类/归档只留这一篇，友链/订阅/旅行/更新日志/音乐一律空 —— 供微信审核用。
   * 构建期开关，改动需重新 build。
   */
  miniFakeData: boolean;
  /** 文章页「本文可在【手机】上看」入口开关 */
  mobileQr: boolean;
  /** 文章页「本文可在【小程序】上看」入口开关（还需运行时配置 WECHAT_MINI_* 才显示） */
  miniQr: boolean;
  /** 是否暴露 MCP Server（POST /mcp 只读检索接口）；关闭后该路由一律 404。改动需重新 build */
  mcp: boolean;
  /** 高德地图接入配置 */
  amap: AmapConfig;
}

/** 高德地图接入配置 */
export interface AmapConfig {
  /** 生产环境是否经服务端同源代理 /_AMapService 取地图密钥（key 不下发到浏览器）；开发环境恒直连，此项不生效 */
  proxy: boolean;
  /** 是否在订阅页 / 友链页 / 首页 / 留言板 / 关于页展示指向地图页的入口胶囊；未配好高德 apikey 时置 false 以免死链 */
  entry: boolean;
}

// ==================== EdgeOne ====================

/**
 * EdgeOne 接入配置（非密钥项）
 *
 * 密钥与站点 ID 只走运行时环境变量，不写入本文件：
 *   EDGEONE_ZONE_ID / EDGEONE_SECRET_ID / EDGEONE_SECRET_KEY（缓存刷新；Secret 缺省复用 COS_*）
 *   ORIGIN_VERIFY_SECRETS（回源校验）
 * nginx 生成器仍兼容旧的 DEPLOY_CDN_DOMAIN / DEPLOY_ENABLE_CDN_REDIRECT 环境变量覆盖。
 */
export interface EdgeOneConfig {
  /** 静态资源与上传文件 301 跳转到 site.cdnUrl（未配置 CDN 域名时自动禁用；Nuxt routeRules 与 nginx 生成脚本共用） */
  redirectStatic: boolean;
  /** 页面边缘缓存：nginx 透传源站 Cache-Control（关闭时 nginx 强制 no-cache） */
  cachePages: boolean;
  /** 边缘缓存刷新（CreatePurgeTask） */
  purge: EdgeOnePurgeConfig;
  /** 回源校验（回源密钥请求头拦截直连） */
  originVerify: EdgeOneOriginVerifyConfig;
  /** 图片按需处理（EdgeOne 边缘函数 + URL 查询参数）；未命中 cdnHosts 时回退原图 */
  imageOptimize: ImageOptimizeConfig;
}

/** 图片按需处理配置 */
export interface ImageOptimizeConfig {
  /** 总开关：关闭后所有图片地址原样返回，不生成带处理参数的 URL */
  enabled: boolean;
  /** 已部署 EdgeOne 图像处理边缘函数的 CDN 主机名；未命中或留空时回退原图 */
  cdnHosts: readonly string[];
  /** 默认输出质量（1-100），调用方未显式传 quality 时使用 */
  defaultQuality: number;
  /** 正文 Markdown 图片的目标宽度（像素） */
  markdownWidth: number;
  /** LivePhoto 等未显式传宽度的组件默认目标宽度（像素） */
  livePhotoWidth: number;
  /** 卡片响应式 srcset 宽度档位（像素） */
  cardWidths: readonly number[];
}

/** 边缘缓存刷新配置 */
export interface EdgeOnePurgeConfig {
  /** 总开关：关闭后写库自动刷新、启动刷新、后台手动刷新与 MCP 刷新都停用 */
  enabled: boolean;
  /** 写库后自动刷新受影响的 URL */
  autoPurge: boolean;
  /** 服务启动时若构建哈希变化则刷新一次边缘缓存 */
  onStartup: boolean;
  /** 刷新范围：route=按路由精确刷；site=合并成根目录一条（省额度、多回源） */
  scope: "route" | "site";
  /** 单次提交条数上限；0 = 按套餐实时读取（缺省 50） */
  batchSize: number;
  /** EdgeOne API 地域，空串为默认 */
  region: string;
  /** EdgeOne API Host：大陆 teo.tencentcloudapi.com，国际站 teo.intl.tencentcloudapi.com */
  apiHost: string;
}

/** 回源校验配置（真正启用还需 .env 配置 ORIGIN_VERIFY_SECRETS） */
export interface EdgeOneOriginVerifyConfig {
  /** 总开关：关闭后 nginx 与 Nitro 都不校验回源密钥头 */
  enabled: boolean;
  /** 回源密钥请求头名，须与 EdgeOne 规则引擎一致 */
  header: string;
  /** log = 只记录日志不拦截；enforce = 不匹配返回 403 */
  mode: "log" | "enforce";
  /** 直连源站允许的旁路路径（精确匹配，不含 query） */
  bypassPaths: string[];
}

// ==================== 日志 ====================

/**
 * 日志配置（server/utils/log.ts 消费）
 *
 * 目录、开关、切分与保留都在此处集中管理；`LOGS_DIR` 环境变量仍可覆盖 `dir`（Docker 挂卷 / 测试指向 tmpdir）。
 */
export interface SiteLogsConfig {
  /** 文件日志总开关：false 时所有日志只打 console 不落盘 */
  file: boolean;
  /** 日志根目录（每类别一个子目录、每天一个文件）；`LOGS_DIR` 环境变量优先于此值 */
  dir: string;
  /**
   * 文件行格式。占位符：
   *   {ts}    —— ISO 时间（毫秒精度）
   *   {tag}   —— 分类标签（中文 display：访问/审计/认证/外部/缓存/限流/任务/监控/应用）
   *   {level} —— INFO / WARN / ERROR（英文，兼容 logrotate/grok 等常用解析器）
   *   {msg}   —— 短消息
   *   {caller}—— "file:line"（可选；只有 logWithCaller() 会带，普通 log.*() 输出 ":-"）
   *   {kv}    —— k=v k2=v2 ... 字符串（field 为空时包含空格 / 换行 → JSON.stringify）
   */
  lineFormat: string;
  /** 单个日志文件大小上限（MB），超出后切分为 {date}.1.log、{date}.2.log…；≤0 视为不切分 */
  maxFileSizeMb: number;
  /** 每类别日志保留天数，新的一天首次写入时清理过期文件；0 = 永久保留 */
  retentionDays: number;
  /** 分类落盘开关（键 = logs/<类别>/ 子目录名，须与 shared/constants.ts LOG_TAG_LABELS 一致）：false 的类别只打 console 不落盘 */
  categories: LogCategoriesConfig;
}

/** 日志分类落盘开关集（site.config.ts logs.categories） */
export interface LogCategoriesConfig {
  /** 每个 API 请求 1 行（访问日志，量最大，磁盘紧张时第一个关它） */
  access: boolean;
  /** 管理操作审计（后台增删改、登录等敏感动作留痕） */
  audit: boolean;
  /** 认证事件（登录/登出/2FA/会话） */
  auth: boolean;
  /** 第三方服务调用（mail/cos/github/amap/captcha） */
  external: boolean;
  /** ISR 缓存失效记录 */
  cache: boolean;
  /** 限流命中（warn 级） */
  ratelimit: boolean;
  /** 定时任务（定时发布扫描等） */
  cron: boolean;
  /** 错误监控自身（异常入站 + 邮件发送结果） */
  monitor: boolean;
  /** 通用兜底——没有合适分类时的日志，建议保持开启 */
  app: boolean;
}

/**
 * 类型守卫函数，提供 TypeScript 类型推导与 IDE 悬浮提示。
 *
 * 类似 Vite 的 `defineConfig`，确保配置字段符合 {@link SiteConfig} 类型约束。
 *
 * @param config - 站点配置对象
 * @returns 原样返回 config，类型被收窄为 SiteConfig
 */
export function defineSiteConfig(config: SiteConfig): SiteConfig {
  return config;
}
