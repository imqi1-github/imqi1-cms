// 本地收藏与阅读历史类型（仅存 uni storage，不上传服务端）

/** 收藏/历史列表项共用的文章摘要 */
export interface ReadingArticle {
  /** 文章 id */
  id: number
  /** 文章标题 */
  title: string
  /** 封面绝对地址，无则为空串 */
  cover: string
  /** 发布时间文本 */
  publishedAt: string
  /** 是否图片版式文章（打开详情时带 photo=1） */
  photo: boolean
  /** 以下角标字段可缺省：旧版本留存的条目没有这些字段 */
  coverCount?: number
  manyCovers?: boolean
  travelCount?: number
}

/** 收藏条目 */
export interface FavoriteItem extends ReadingArticle {
  /** 收藏时间戳（毫秒） */
  savedAt: number
}

/** 阅读历史条目（含上次阅读位置与进度） */
export interface HistoryItem extends ReadingArticle {
  /** 最近阅读时间戳（毫秒） */
  readAt: number
  /** 上次阅读滚动位置（px） */
  scrollTop: number
  /** 阅读进度 0-100 */
  progress: number
}

/** 收藏/历史页签 */
export type ReadingTab = 'favorites' | 'history'

/** 收藏/历史页展示条目 */
export interface ReadingDisplayItem extends ReadingArticle {
  /** 时间/进度说明文案 */
  meta: string
  /** 阅读进度 0-100 */
  progress: number
  /** 是否历史条目 */
  isHistory: boolean
}

/** 保存的阅读位置 */
export interface ReadingPosition {
  /** 滚动位置（px） */
  scrollTop: number
  /** 阅读进度 0-100 */
  progress: number
  /** 更新时间戳（毫秒） */
  updatedAt: number
}
