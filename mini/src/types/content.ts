// 首页展示用的内容类型（与后端字段命名保持一致）

/** 首页文章卡片：仅展示封面、标题、发布时间 */
export interface ArticleCard {
  /** 文章唯一 id，用作列表 key */
  id: number
  /** 文章标题 */
  title: string
  /** 封面图地址 */
  cover: string
  /** 封面图数量 */
  coverCount: number
  /** 是否开启多封面展示 */
  manyCovers: boolean
  /** 关联足迹地点数量（仅启用中的） */
  travelCount: number
  /** 已格式化好的发布时间文本，如 "3 天前" */
  publishedAt: string
  /** 原始发布时间 ISO 字符串，便于后续扩展 */
  created: string
  /** 所属分类 */
  categories: ArticleCategory[]
  /** 标签名 */
  tags: string[]
}

/** 首页卡片用的精简分类 */
export interface ArticleCategory {
  name: string
  slug: string
}

/** 文章所属分类 */
export interface ContentCategory {
  mid: number
  name: string
  /** 分类 slug，用于跳转分类详情页 */
  slug: string
}

/** 文章标签 */
export interface ContentTag {
  mid: number
  name: string
  slug: string
}

/** 文章关联的足迹地点 */
export interface ContentTravel {
  id: number
  name: string
}

/** 相关文章项 */
export interface RelatedContent {
  id: number
  title: string
  /** 封面绝对地址，无封面时为空串 */
  cover: string
  coverCount: number
  manyCovers: boolean
  travelCount: number
  publishedAt: string
  /** 是否图片文章，进入详情时带 photo=1 */
  photo: boolean
}

/** 文章封面项：图片地址 + 标题，标题无则为空字符串 */
export interface ContentCover {
  url: string
  title: string
}

/** 文章详情（来自 /mini/content/[id]），content 为 Markdown 原文 */
export interface ContentDetail {
  /** 文章唯一 id */
  id: number
  /** 文章标题 */
  title: string
  /** 网页版文章地址（复制链接 / 分享用） */
  url: string
  /** 文章描述 / 摘要，无则为空字符串 */
  description: string
  /** Markdown 原文，交给端上解析器渲染 */
  content: string
  /** 首张封面绝对地址，无封面时为空字符串 */
  cover: string
  /** 全部封面（含标题），可能为空数组 */
  covers: ContentCover[]
  /** 是否开启多封面展示 */
  manyCovers: boolean
  /** 文章所属分类，可能为空数组 */
  categories: ContentCategory[]
  /** 文章标签，可能为空数组 */
  tags: ContentTag[]
  /** 关联的足迹地点，可能为空数组 */
  travels: ContentTravel[]
  /** 相关文章，可能为空数组 */
  related: RelatedContent[]
  /** 已格式化好的发布时间文本，如 "3 天前" */
  publishedAt: string
  /** 原始发布时间 ISO 字符串 */
  created: string
  showToc: boolean
  likesEnabled: boolean
  /** 小程序评论开关（服务端下发）；false 时评论区（含加载骨架）不渲染 */
  commentEnabled: boolean
}

export interface DiscoveryItem {
  id: number
  title: string
  cover: string
  coverCount: number
  manyCovers: boolean
  travelCount: number
  publishedAt: string
  photo: boolean
  snippet: string
}

export interface DiscoveryResult {
  items: DiscoveryItem[]
  more: boolean
}

export interface PopularTag {
  mid: number
  name: string
  count: number
}

export interface LikeState {
  count: number
  liked: boolean
}
