/**
 * 首页数据类型。
 *
 * 数据源：/api/home-data 聚合接口（见 server/api/home-data.get.ts）。
 * 这里只声明首页实际用到的字段，接口多返回的字段不落到类型上。
 */

/** 分类 / 标签元信息 */
export interface HomeMeta {
  name: string;
  slug: string;
}

/** 封面图 */
export interface HomeCover {
  url: string;
  desc?: string;
  width?: number | null;
  height?: number | null;
}

/** 分类条目（附文章数） */
export interface HomeCategory {
  mid: number;
  name: string;
  slug: string;
  desc: string;
  contentCount: number;
}

/** 文章条目 */
export interface HomeContent {
  cid: number;
  title: string;
  slug: string;
  desc?: string;
  covers: HomeCover[];
  many_covers?: boolean;
  /** 关联的启用地点数（封面角标用） */
  travelCount?: number;
  created: string | Date;
  commentsNum?: number;
  like_num?: number;
  categories?: HomeMeta[];
  tags?: HomeMeta[];
}

/** 分类下的文章块 */
export interface HomeCategoryBlock {
  category: {
    mid: number;
    name: string;
    desc: string;
    slug: string;
  };
  contents: HomeContent[];
}

/** 图片文章（只带封面，用于图片墙） */
export interface HomePhoto {
  cid: number;
  title: string;
  slug: string;
  covers: HomeCover[];
  categories: HomeMeta[];
}

/** 订阅源文章 */
export interface HomeSubscribe {
  id: number;
  title: string;
  link?: string;
  description?: string;
  cover?: string | null;
  pubDate?: string | Date;
  subscribeName?: string;
  subscribeAvatar?: string;
}

/** 更新日志条目 */
export interface HomeChangelog {
  id: number;
  content: { type: string; html: string }[];
  create_time: string | Date;
}

/** /api/home-data 的 data 段 */
export interface HomePayload {
  site: { photoCategorySlug: string };
  categories: HomeCategory[];
  recentContents: HomeContent[];
  categoryRecentContents: HomeCategoryBlock[];
  photoContents: HomePhoto[];
  subscribePosts: HomeSubscribe[];
  changelogs: HomeChangelog[];
}

/** Hero 词带条目：给了 to 就是可点击链接 */
export interface MarqueeItem {
  text: string;
  to?: string;
}
