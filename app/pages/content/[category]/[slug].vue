<script setup lang="ts">
import "swiper/css";
import "swiper/css/navigation";
import "swiper/css/pagination";
import {
    computed,
    onMounted,
    onUnmounted,
    ref,
    useTemplateRef,
    watch,
} from "vue";

import { COMMENT_ANCHOR_RETRY_INTERVAL_MS, COMMENT_ANCHOR_RETRY_TIMES } from "#shared/constants";
import LivePhoto from "~/components/LivePhoto.vue";
import type { ContentDetailResponse } from "~/types/apis/content/detail";
import type { RelatedContent } from "~/types/apis/content/related-contents";
import type { TocItem } from "~/types/apis/toc";
import type {
    MarkdownAttachmentImage,
    MarkdownImageDimensions,
} from "~/types/pages/content-detail";
import { siteConfig } from "~~/site.config";

const route = useRoute();
const categorySlug = route.params.category as string;
const slug = route.params.slug as string;

// 离场淡出：旧页在新页数据就绪前完整淡出（Suspense 挂起时长覆盖 fadeDuration），SSR/水合为 no-op
await useFadeOutOnNavigate();

// 从 URL 获取分类信息
const { data: categoryData } = await useFetch(`/api/category/${categorySlug}`, {
  headers: getInternalRequestHeaders(),
});
const categoryFromUrl = computed(() => categoryData.value?.data || null);

const isHydrated = ref(false);

// 格式化日期：hydration 完成前返回绝对日期，完成后返回相对时间（实现在 utils/formatDate）
function formatDate(date: string | Date): string {
  return formatHydratedDate(date, isHydrated.value);
}

// 获取文章数据 - 使用新的 API 格式
const { data, pending, error, refresh } = await useFetch<ContentDetailResponse>(
  `/api/contents/${categorySlug}/${slug}`,
  {
    headers: getInternalRequestHeaders(),
  },
);

const content = computed(() => data.value?.data);

// 仅当真实 404（文章不存在）才算未找到，避免瞬时 500/超时被 SSR 固化成 404、客户端误显示「文章未找到」。
// 对照 category/[slug].vue：用 error.statusCode===404 判别，其余错误走 isError 呈现可重试态。
const isNotFound = computed(
  () =>
    !pending.value &&
    !content.value &&
    (error.value?.statusCode === 404 || error.value?.status === 404),
);
// 非 404 的加载错误（瞬时 DB 抖动/网络/超时）：保留标题并给重试，不触发 setResponseStatus(404)
const isError = computed(
  () => !pending.value && !!error.value && !isNotFound.value,
);

// 文章不存在时让 SSR 返回 404（后端 API 已抛 404，但页面需显式设置状态码，否则 SSR 返 200 形成 soft-404）
if (import.meta.server) {
  const event = useRequestEvent();
  if (event && isNotFound.value) setResponseStatus(event, 404);
}

const categories = computed(
  () => content.value?.contentrelations?.map((r) => r.metas) || [],
);
const covers = computed(() => content.value?.parsedCovers || []);
const tags = computed(() => content.value?.tags || []);

// 判断封面类型
const hasCover = computed(() => covers.value.length > 0);
const hasManyCovers = computed(
  () => content.value?.many_covers && covers.value.length > 1,
);

const firstCover = computed(() => covers.value[0]);
const firstCoverUrl = computed(() => firstCover.value?.url || "");

const stripUrlDecorations = (value: string) => {
  const hashIndex = value.indexOf("#");
  const withoutHash = hashIndex >= 0 ? value.slice(0, hashIndex) : value;
  const queryIndex = withoutHash.indexOf("?");
  return queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
};

const getImageFileName = (value: string) => {
  const normalized = value.replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean);
  return segments.at(-1) || "";
};

const normalizeImagePathname = (value: string) => {
  const clean = stripUrlDecorations(value);
  try {
    return new URL(clean).pathname;
  } catch {
    return clean;
  }
};

const normalizeImageKey = (value: string) => {
  try {
    return decodeURIComponent(
      normalizeImagePathname(value).replace(/^\/+/, ""),
    );
  } catch {
    return normalizeImagePathname(value).replace(/^\/+/, "");
  }
};

const buildImageKeys = (url: string) => {
  const key = normalizeImageKey(url);
  const candidates = [key];

  if (!key.startsWith("uploads/")) {
    candidates.push(`uploads/${key}`);

    const fileName = getImageFileName(key);
    const datedName = /^(\d{4})-(\d{2})-\d{2}-/.exec(fileName);
    if (datedName) {
      candidates.push(`uploads/${datedName[1]}/${datedName[2]}/${fileName}`);
    }
  } else {
    candidates.push(key.replace(/^uploads\//, ""));
  }

  const fileName = getImageFileName(key);
  if (fileName) {
    candidates.push(fileName);
  }

  return new Set(candidates.filter(Boolean));
};

const hasSharedImageKey = (a: Set<string>, b: Set<string>) => {
  for (const key of a) {
    if (b.has(key)) return true;
  }
  return false;
};

const markdownImageAttachments = computed(() => {
  const images = (content.value?.markdownImages ||
    []) as MarkdownAttachmentImage[];
  return images.map((image) => ({
    keys: buildImageKeys(image.url),
    width: image.width,
    height: image.height,
  }));
});

const findMarkdownImageDimensions = (url: string): MarkdownImageDimensions => {
  const imageKeys = buildImageKeys(url);
  const matched = markdownImageAttachments.value.find((image) =>
    hasSharedImageKey(image.keys, imageKeys),
  );

  return {
    width: matched?.width ?? null,
    height: matched?.height ?? null,
  };
};

// 使用全局站点设置
const { siteSettings, siteUrl } = useSiteSettings();
const siteName = computed(
  () => siteSettings.value?.siteName || siteConfig.site.name,
);
const commentEnabled = computed(
  () => siteSettings.value?.commentEnabled ?? true,
);

// 使用全局认证状态
const { isLoggedIn, isLoadingAuth } = useAuth();

// 判断是否为图片分类
const photoCategorySlug = computed(
  () => siteSettings.value?.photoCategorySlug ?? "",
);
const isPhotoCategory = computed(
  () => categorySlug === photoCategorySlug.value,
);

// 相关文章：cid reactive → URL 非空触发 useFetch；SSR 阶段拉到、浏览器 hydrate 不重发
const relatedURL = computed(() =>
  content.value?.cid
    ? `/api/related-contents/${content.value.cid}?limit=3`
    : "",
);
const { data: relatedContentsData, pending: relatedContentsPending } =
  useFetch<{ success: boolean; data: RelatedContent[] }>(relatedURL, {
    headers: getInternalRequestHeaders(),
    key: () => `related-contents-${content.value?.cid ?? "none"}`,
  });

const tocItems = ref<TocItem[]>([]);
const activeTocId = ref("");

const relatedContents = computed(() =>
  relatedContentsData.value?.success
    ? relatedContentsData.value.data.slice(0, 3)
    : [],
);

// 根据文章的 show_toc 字段预留目录区域，避免客户端提取目录后产生布局偏移
const shouldReserveToc = computed(() => Boolean(content.value?.show_toc));

// 根据文章的 show_toc 字段和实际标题数量决定是否显示目录内容
const showToc = computed(() => {
  return shouldReserveToc.value && tocItems.value.length > 0;
});

// 提取目录
const extractToc = () => {
  // 只在客户端执行
  if (!import.meta.client) return;

  const contentBody = document.querySelector(".article-body");
  if (!contentBody) return;

  const headings = contentBody.querySelectorAll("h2, h3");
  const items: TocItem[] = [];

  headings.forEach((heading, index) => {
    const id = `heading-${index}`;
    heading.id = id;
    items.push({
      id,
      text: heading.textContent || "",
      level: heading.tagName === "H2" ? 2 : 3,
    });
  });

  tocItems.value = items;
};

// 滚动到指定标题
const scrollToHeading = (id: string) => {
  const element = document.getElementById(id);
  if (element) {
    const headerOffset = 100;
    const elementPosition = element.getBoundingClientRect().top;
    const offsetPosition = elementPosition + window.scrollY - headerOffset;

    window.scrollTo({
      top: offsetPosition,
      behavior: "smooth",
    });

    activeTocId.value = id;
  }
};

// 滚动到指定评论
const scrollToComment = (hash: string) => {
  // 只在客户端执行
  if (!import.meta.client) return;

  // 从 hash 中提取评论 ID（格式：#comment-123）
  const commentId = hash.replace(/^#comment-/, "");
  if (!commentId) return;

  const elementId = `comment-${commentId}`;
  const element = document.getElementById(elementId);

  if (element) {
    const headerOffset = 130;
    const elementPosition = element.getBoundingClientRect().top;
    const offsetPosition = elementPosition + window.scrollY - headerOffset;

    window.scrollTo({
      top: offsetPosition,
      behavior: "smooth",
    });

    // 高亮评论
    element.classList.add(
      "ring-2",
      "ring-blue-500",
      "ring-offset-2",
      "dark:ring-offset-slate-900",
    );
    setTimeout(() => {
      element.classList.remove(
        "ring-2",
        "ring-blue-500",
        "ring-offset-2",
        "dark:ring-offset-slate-900",
      );
    }, 3000);
  }
};

// 监听滚动，更新当前激活的目录项
const handleTocScroll = () => {
  // 只在客户端执行
  if (!import.meta.client) return;

  try {
    const headings = document.querySelectorAll(
      ".article-body h2, .article-body h3",
    );
    let currentId = "";

    headings.forEach((heading) => {
      const rect = heading.getBoundingClientRect();
      if (rect.top <= 150) {
        currentId = heading.id;
      }
    });

    if (currentId) {
      activeTocId.value = currentId;
    }
  } catch (error) {
    console.error("目录滚动监听错误:", error);
  }
};

// 页面元数据
// 使用一个固定的初始值，避免服务端和客户端不一致
const pageTitle = ref(`文章加载中... - ${siteName.value}`);

// 在数据加载完成后更新标题
watch(
  [content, isNotFound],
  ([newContent, notFound]) => {
    if (notFound) {
      pageTitle.value = `页面未找到 - ${siteName.value}`;
    } else if (newContent?.title) {
      pageTitle.value = `${newContent.title} - ${siteName.value}`;
    }
  },
  { immediate: true },
);

// SEO 元数据
const seoMeta = computed(() => {
  // 文章不存在或加载中时仍需设置标题（pageTitle 已由 watch 维护），否则文档 <title> 会缺失
  if (!content.value) return { title: pageTitle.value, meta: undefined, link: undefined };

  // 统一用站点 URL + 路由路径：og:url / canonical 必须稳定，不应随客户端 query/hash 变化
  const fullUrl = `${siteUrl.value}${route.path}`;

  const keywords = tags.value.map((tag) => tag.name).join(", ");
  const description = content.value.desc || "";
  const coverImage = firstCoverUrl.value;
  const authorName =
    content.value.user?.nickname ||
    content.value.user?.name ||
    siteConfig.site.name;
  const publishDate = content.value.create_time || content.value.update_time;
  const modifyDate = content.value.update_time;

  return {
    title: pageTitle.value,
    // 元素逐个 as const 以保留字面量键；数组整体不能 as const（useHead 要求可变数组）
    meta: [
      // 基础元信息
      { name: "description", content: description } as const,
      { name: "keywords", content: keywords } as const,
      { name: "author", content: authorName } as const,

      // Open Graph
      { property: "og:type", content: "article" } as const,
      { property: "og:title", content: content.value.title } as const,
      { property: "og:description", content: description } as const,
      { property: "og:image", content: coverImage } as const,
      { property: "og:url", content: fullUrl } as const,
      { property: "og:site_name", content: siteName.value } as const,
      { property: "article:published_time", content: publishDate } as const,
      { property: "article:modified_time", content: modifyDate } as const,
      { property: "article:author", content: authorName } as const,
      ...categories.value.map((cat) => ({
        property: "article:section",
        content: cat.name,
      } as const)),
      ...tags.value.map((tag) => ({
        property: "article:tag",
        content: tag.name,
      } as const)),

      // Twitter Card
      {
        name: "twitter:card",
        content: coverImage ? "summary_large_image" : "summary",
      } as const,
      { name: "twitter:title", content: content.value.title } as const,
      { name: "twitter:description", content: description } as const,
      { name: "twitter:image", content: coverImage } as const,
      { name: "twitter:site", content: siteConfig.seo.twitterSite } as const,

      // 其他
      { name: "robots", content: "index, follow" } as const,
      { name: "googlebot", content: "index, follow" } as const,
    ],
    link: [
      {
        rel: "canonical",
        href: fullUrl,
      } as const,
      {
        rel: "alternate",
        type: "application/rss+xml",
        title: "《" + (content.value?.title ?? "") + "》的评论",
        href: `/feed/comments/${content.value?.cid ?? ""}`,
      } as const,
    ],
  };
});

useHead(() => seoMeta.value);

// 文章手机端扫码查看：复用 /api/qr 通用接口，QR 内容为规范 URL
const articleQr = computed(
  () => `/api/qr?text=${encodeURIComponent(`${siteUrl.value}${route.path}`)}`,
);

// 小程序码（「文章小程序端看」）：懒加载，避免每篇都调微信 API；出错自动隐藏
// 注意走公开 /api/qrcode（/api/mini/* 在会签 HMAC 鉴权，主站 <img> 无签名会 401）
const miniQrUrl = computed(() => `/api/qrcode?cid=${content.value?.cid ?? ""}`);
const miniQrFailed = ref(false);
// CC 栏入口：悬浮显示对应码；小程序在 site.config 开启且运行时配了凭据才显示
const hoverQr = ref<"mobile" | "mini" | null>(null);
const { miniQrEnabled } = useSiteSettings();
const mobileQrEnabled = siteConfig.features.mobileQr;
const miniQrShown = computed(
  () =>
    siteConfig.features.miniQr && miniQrEnabled.value && !miniQrFailed.value,
);

// 悬浮出码：离开胶囊/码后延迟关闭，给「从胶囊移到码」留时间；码用绝对定位避免挤占布局
let qrHideTimer: ReturnType<typeof setTimeout> | null = null;
function showQr(v: "mobile" | "mini") {
  if (qrHideTimer) {
    clearTimeout(qrHideTimer);
    qrHideTimer = null;
  }
  hoverQr.value = v;
}
function keepQr() {
  if (qrHideTimer) {
    clearTimeout(qrHideTimer);
    qrHideTimer = null;
  }
}
function hideQrSoon() {
  if (qrHideTimer) clearTimeout(qrHideTimer);
  qrHideTimer = setTimeout(() => {
    hoverQr.value = null;
  }, 180);
}

// 监听文章数据变化，触发渐入动画
watch(
  () => content.value,
  (newContent) => {
    // 设置页面标题供导航栏使用
    if (newContent?.title) {
      const { setPageTitle, setPageCategory } = usePageTitle();
      setPageTitle(newContent.title, "ri:file-edit-line");

      // 设置分类信息（从 URL 查询的分类信息中获取）
      if (categoryFromUrl.value) {
        setPageCategory({
          name: categoryFromUrl.value.name,
          slug: categoryFromUrl.value.slug ?? "",
        });
      }
    }

    // 只在客户端执行
    if (import.meta.client && newContent) {
      // 使用 setTimeout 确保 DOM 完全渲染
      setTimeout(() => {
        const article = document.querySelector("article.animate-fade-in");
        if (!article) return;

        const header = article.querySelector("header.article-cover");
        const contentBody = article.querySelector(".article-body");
        const metaLicenseBox = article.querySelector(".meta-license-box");

        // 减少动效偏好：仍切到终态 class（保持 DOM 状态与视觉一致），
        // 但 reduced-motion.css 已关掉过渡，切换不产生动画
        // 首先渐入文章主要内容
        header?.classList.remove("opacity-0", "translate-y-8");
        header?.classList.add("opacity-100", "translate-y-0");
        contentBody?.classList.remove("opacity-0", "translate-y-8");
        contentBody?.classList.add("opacity-100", "translate-y-0");
        metaLicenseBox?.classList.remove("opacity-0", "translate-y-8");
        metaLicenseBox?.classList.add("opacity-100", "translate-y-0");
      }, 100);
    }
  },
  { immediate: true },
);

// 相关文章区块渐入：数据在 SSR 首帧直达，但 SPA 导航下是异步晚到。旧版只在 onMounted 里
// 固定 200ms 定时查 DOM —— 若相关文章晚于 200ms 才拉到（网络慢/DB 慢），区块已渲染却停在
// opacity-0 永不消退，用户看到的即「相关文章位置空缺」。改 watch 数据长度：SSR 首帧 immediate
// 触发、SPA 数据到达时 watch 触发，两条路径都覆盖。
function revealRelatedSection() {
  const relatedSection = document.querySelector(".related-contents-section");
  if (relatedSection && relatedSection.classList.contains("opacity-0")) {
    relatedSection.classList.remove("opacity-0", "translate-y-8");
    relatedSection.classList.add("opacity-100", "translate-y-0");
  }
}
watch(
  () => relatedContents.value.length,
  (len) => {
    if (import.meta.client && len > 0) setTimeout(revealRelatedSection, 200);
  },
  { immediate: true },
);

// 评论区：数据仍由客户端 CommentList 拉取，但区块本身挂载即渲染（v-if 仅 commentEnabled），
// onMounted 定时即可。时序：正文 100ms → 相关文章 200ms → 评论 300ms，层级递进。
onMounted(() => {
  setTimeout(() => {
    const commentSection = document.querySelector(".comment-section");
    if (commentSection && commentSection.classList.contains("opacity-0")) {
      commentSection.classList.remove("opacity-0", "translate-y-8");
      commentSection.classList.add("opacity-100", "translate-y-0");
    }
  }, 300);
});

// 监听路由 hash 变化，滚动到评论
watch(
  () => route.hash,
  (newHash) => {
    if (newHash && newHash.startsWith("#comment-")) {
      // 等待 DOM 更新和评论渲染
      nextTick(() => {
        // 评论区异步渲染，元素未挂载前持续重试，耗尽后才滚动
        let attempts = 0;
        const checkAndScroll = () => {
          const commentId = newHash.replace(/^#comment-/, "");
          const element = document.getElementById(`comment-${commentId}`);
          if (element || attempts >= COMMENT_ANCHOR_RETRY_TIMES) {
            scrollToComment(newHash);
          } else {
            attempts++;
            setTimeout(checkAndScroll, COMMENT_ANCHOR_RETRY_INTERVAL_MS);
          }
        };
        checkAndScroll();
      });
    }
  },
  { immediate: true },
);

// 灯箱画廊容器引用
const lightboxContainer = useTemplateRef<HTMLDivElement>("lightboxContainer");

// 注册画廊容器：全局灯箱在点击时才按容器内的 [data-lightbox] 收集幻灯片
const { register, unregister } = useLightbox();
// 模板 ref 会在子树卸载时被同步置 null（早于 onUnmounted 触发，见 runtime-core unmount），
// 所以挂载时把元素本身留存一份；否则卸载时传进去的是 null，注销成了空操作，
// 容器会永久留在模块级 Set 里，连同整棵已分离 DOM 一起泄漏。
let lightboxEl: HTMLElement | null = null;

// 将非关键初始化延后到浏览器空闲帧，避免与页面渐入抢占主线程
const runIdle = (cb: () => void) => {
  if (
    import.meta.client &&
    typeof window !== "undefined" &&
    typeof window.requestIdleCallback === "function"
  ) {
    window.requestIdleCallback(cb, { timeout: 1000 });
  } else {
    setTimeout(cb, 300);
  }
};

// 初始化页面功能
onMounted(() => {
  isHydrated.value = true;
  lightboxEl = lightboxContainer.value;
  register(lightboxEl);

  // markdown 正文增强（代码块复制/折叠、表格转置、横向滚动羽化、富组件、图片水合）
  // 由 MarkdownBody 组件内部 onMounted 自动调用,本页不再手动 mount。
  // 下面只负责目录构建与滚动监听(页面级关注点)。

  // 初始化目录
  nextTick(() => {
    // 目录构建与滚动监听延后到 idle，避免与首屏渐入抢占主线程帧
    runIdle(() => {
      extractToc();
      window.addEventListener("scroll", handleTocScroll);
    });
  });
});

// 注销画廊容器与滚动监听
onUnmounted(() => {
  unregister(lightboxEl);
  window.removeEventListener("scroll", handleTocScroll);
});

// 点赞：SSR 注入 likeCount 作初始计数，liked 留客户端挂载后 refresh() 拉取
// （SSR 阶段读 fingerprint 需 H3 事件，跳过；客户端 onMounted 后合流服务端 + localStorage）
const articleCid = content.value?.cid ?? 0;
const {
  count: likeCount,
  liked: likedByMe,
  pending: likePending,
  burstKey,
  refresh: refreshLike,
  like: likeContent,
} = useContentLike(articleCid, false, content.value?.likeCount ?? 0);

onMounted(() => {
  // 客户端合流服务端 liked + localStorage，防 SSR 时 fingerprint 漂移
  if (articleCid > 0) refreshLike();
});
</script>

<template>
  <div
    ref="lightboxContainer"
    :class="[
      'mx-auto w-full flex flex-col justify-center items-center',
      isPhotoCategory
        ? shouldReserveToc
          ? 'max-w-375'
          : 'max-w-350'
        : shouldReserveToc
          ? 'max-w-250'
          : 'max-w-225',
    ]"
  >
    <div v-if="pending" class="py-20 text-center">
      <div
        class="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"
      />
      <p class="mt-2 text-slate-500">加载中...</p>
    </div>

    <NotFound v-else-if="isNotFound" />

    <!-- 非 404 加载错误：保留标题并给重试，避免瞬时故障被渲染成 NotFound/被 SSR 写成 404 -->
    <div
      v-else-if="isError"
      class="text-center py-24 fade-in-element opacity-0 translate-y-8 duration-600 ease-out"
    >
      <Icon
        name="lucide:alert-circle"
        aria-hidden="true"
        class="size-12 text-destructive mx-auto mb-4"
      />
      <h2 class="text-xl font-bold mb-2">加载失败</h2>
      <p class="text-muted-foreground mb-4">请稍后重试</p>
      <button
        type="button"
        class="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 cursor-pointer"
        @click="refresh()"
      >
        <Icon name="lucide:refresh-cw" class="size-4" />
        重试
      </button>
    </div>

    <article v-else-if="content" class="w-full animate-fade-in">
      <!-- 标题区域 -->
      <header
        :class="[
          'opacity-0 translate-y-8 duration-300 ease-out',
          !hasCover ? 'flex flex-col items-center' : '',
        ]"
        class="article-cover"
      >
        <!-- 多封面轮播（原始样式，glow 挂在每张幻灯片上，见 CoverSwiper） -->
        <template v-if="hasManyCovers">
          <CoverSwiper
            :covers="covers"
            :is-photo-category="isPhotoCategory"
          />
          <h1
            id="article-title"
            class="text-[3em] font-extrabold leading-tight mb-2.5 text-slate-900 dark:text-slate-100 wrap-break-word"
          >
            {{ content.title }}
          </h1>
            <div class="mb-5">
              <div
                v-if="content.desc"
                class="text-sm text-slate-600 dark:text-slate-400 leading-relaxed"
              >
                {{ content.desc }}
              </div>
              <ClientOnly>
                <a
                  v-if="isLoggedIn && !isLoadingAuth"
                  :href="`/admin/contents/edit?cid=${content.cid}`"
                  target="_blank"
                  class="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline mt-2"
                >
                  <Icon name="lucide:edit" class="size-3" />
                  编辑此文章
                </a>
              </ClientOnly>
            </div>
        </template>

        <!-- 单封面：标题压在封面上的电影海报式头图 -->
        <div
          v-else-if="hasCover"
          data-glow
          class="relative mb-8 w-full overflow-hidden rounded-3xl border border-slate-200/80 bg-slate-900 dark:border-slate-800"
        >
          <LivePhoto
            :src="firstCoverUrl"
            alt="封面"
            :aspect-ratio="firstCover?.width && firstCover?.height ? `${firstCover.width} / ${firstCover.height}` : '16 / 9'"
            :hover-play="false"
            data-lightbox="gallery"
            :data-caption="covers[0]?.desc || '封面'"
            class="block w-full cursor-zoom-in object-cover"
          />
          <!-- 底部压暗渐变，保证白字可读 -->
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 bg-linear-to-t from-slate-950/85 via-slate-950/35 to-transparent"
          />

          <div class="absolute inset-x-0 bottom-0 p-5 text-white md:p-8 pointer-events-none *:w-fit *:pointer-events-auto">
            <div class="mb-3 flex flex-wrap items-center gap-2 text-xs text-white/75">
              <NuxtLink
                v-for="cat in categories"
                :key="cat.mid"
                v-tooltip="'分类'"
                :to="`/category/${cat.slug}`"
                class="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/25"
              >
                <Icon name="ri:menu-line" class="size-3.5" aria-hidden="true" />
                {{ cat.name }}
              </NuxtLink>
              <span class="inline-flex items-center gap-1">
                <Icon name="ri:calendar-line" class="size-3.5" aria-hidden="true" />
                <time :datetime="content.create_time">
                  {{ formatDate(content.create_time) }}
                </time>
              </span>
            </div>

            <h1
              id="article-title"
              class="max-w-4xl text-[clamp(1.9rem,4.4vw,3.3rem)] font-extrabold leading-tight tracking-tight wrap-break-word [text-shadow:0_2px_12px_rgb(0_0_0/0.35)]"
            >
              {{ content.title }}
            </h1>

            <div class="mt-3 flex flex-wrap items-end justify-between gap-3">
              <p
                v-if="content.desc"
                class="max-w-2xl text-sm leading-relaxed text-white/80"
              >
                {{ content.desc }}
              </p>
              <div v-if="tags.length > 0" class="flex flex-wrap gap-1.5">
                <NuxtLink
                  v-for="tag in tags"
                  :key="tag.slug || tag.name"
                  v-tooltip="'标签'"
                  :to="tag.slug ? `/tag/${tag.slug}` : '#'"
                  :class="[
                    'inline-flex items-center rounded-full bg-white/15 px-2.5 py-0.5 text-xs text-white backdrop-blur-sm transition-colors hover:bg-white/30',
                    tag.slug ? 'cursor-pointer' : 'cursor-default opacity-60',
                  ]"
                >
                  # {{ tag.name }}
                </NuxtLink>
              </div>
            </div>

            <!-- 编辑按钮（仅登录时显示） -->
            <ClientOnly>
              <a
                v-if="isLoggedIn && !isLoadingAuth"
                :href="`/admin/contents/edit?cid=${content.cid}`"
                target="_blank"
                class="mt-3 inline-flex items-center gap-1 text-xs text-white/80 hover:text-white hover:underline"
              >
                <Icon name="lucide:edit" class="size-3" />
                编辑此文章
              </a>
            </ClientOnly>
          </div>
        </div>

        <!-- 无封面：原始样式，不加 glow -->
        <div v-else class="flex flex-col items-center">
          <h1
            id="article-title"
            class="text-[3em] font-extrabold leading-tight mb-2.5 text-slate-900 dark:text-slate-100 wrap-break-word"
          >
            {{ content.title }}
          </h1>

          <div class="mb-5">
            <div
              v-if="content.desc"
              class="text-sm text-slate-600 dark:text-slate-400 leading-relaxed"
            >
              {{ content.desc }}
            </div>
            <!-- 编辑按钮（仅登录时显示） -->
            <ClientOnly>
              <a
                v-if="isLoggedIn && !isLoadingAuth"
                :href="`/admin/contents/edit?cid=${content.cid}`"
                target="_blank"
                class="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline mt-2"
              >
                <Icon name="lucide:edit" class="size-3" />
                编辑此文章
              </a>
            </ClientOnly>
          </div>
        </div>
      </header>

      <!-- 文章内容区域 - 带目录 -->
      <div class="flex gap-8 relative w-full">
        <!-- 目录侧边栏 - 左侧 -->
        <aside
          v-if="shouldReserveToc"
          class="toc-sidebar hidden lg:block w-48 shrink-0 order-first"
        >
          <nav v-if="showToc" class="toc-nav sticky top-24 w-fit">
            <h3
              class="px-2 text-sm font-medium text-slate-900 dark:text-slate-100 mb-3 w-fit max-w-full"
            >
              目录
            </h3>
            <ul class="space-y-1 w-fit max-w-48">
              <li
                v-for="item in tocItems"
                :key="item.id"
                class="max-w-48 wrap-anywhere overflow-hidden text-ellipsis"
              >
                <button
                  :class="[
                    'block text-sm py-1 px-2 rounded transition-colors no-underline text-left cursor-pointer',
                    item.level === 3 ? 'pl-4' : '',
                    activeTocId === item.id
                      ? 'text-blue-600 bg-blue-50 dark:bg-blue-900/20'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800',
                  ]"
                  @click="scrollToHeading(item.id)"
                >
                  {{ item.text }}
                </button>
              </li>
            </ul>
          </nav>
        </aside>

        <!-- 文章正文（图片分类等无正文的文章不渲染空容器，避免与下方元信息之间留出大段空隙） -->
        <MarkdownBody
          v-if="content.renderedContent"
          :html="content.renderedContent"
          :find-image-dimensions="findMarkdownImageDimensions"
          class="min-w-0 w-full opacity-0 translate-y-8 duration-300 ease-out"
        />
      </div>

      <!-- 元信息盒子和 CC 授权 -->
      <div
        class="mt-4 p-4 borde rounded-lg w-full opacity-0 translate-y-8 duration-300 ease-out meta-license-box"
      >
        <!-- 元信息 -->
        <div
          class="flex flex-wrap items-center gap-4 text-sm text-slate-600 dark:text-slate-400"
        >
          <span v-tooltip="'作者'" class="inline-flex items-center gap-0.5">
            <Icon name="ri:user-line" class="size-4" />
            <span>{{
              content.user?.nickname || content.user?.name || "匿名"
            }}</span>
          </span>
          <span v-tooltip="'发布时间'" class="inline-flex items-center gap-0.5">
            <Icon name="ri:calendar-line" class="size-4" />
            <time :datetime="content.create_time">
              {{ formatDate(content.create_time) }}
            </time>
          </span>
          <span
            v-if="categories.length > 0"
            class="inline-flex items-center gap-0.5"
          >
            <Icon name="ri:menu-line" class="size-4" />
            <NuxtLink
              v-for="(cat, index) in categories"
              :key="cat.mid"
              v-tooltip="'分类'"
              :to="`/category/${cat.slug}`"
              class="text-inherit no-underline transition-colors hover:text-blue-600"
            >
              {{ cat.name }}{{ index < categories.length - 1 ? ", " : "" }}
            </NuxtLink>
          </span>
          <span v-if="tags.length > 0" class="inline-flex items-center gap-0.5">
            <Icon name="ri:hashtag" class="size-4" />
            <NuxtLink
              v-for="(tag, index) in tags"
              :key="index"
              v-tooltip="'标签'"
              :to="tag.slug ? `/tag/${tag.slug}` : '#'"
              :class="[
                'hover:text-blue-600 dark:hover:text-blue-500 transition-colors mr-2',
                tag.slug ? 'cursor-pointer' : 'cursor-default opacity-50',
              ]"
            >
              {{ tag.name }}
            </NuxtLink>
          </span>
          <!-- 点赞按钮：ml-auto 推到右侧；wrap 行为下移动到下一行右对齐 -->
          <ClientOnly>
            <LikeButton
              v-if="articleCid > 0"
              :count="likeCount"
              :liked="likedByMe"
              :pending="likePending"
              :burst-key="burstKey"
              class="ml-auto"
              @like="likeContent"
            />
          </ClientOnly>
        </div>

        <!-- CC 协议授权 -->
        <div class="mt-4 pt-4 border-t border-gray-300 dark:border-gray-700">
          <div class="cc-license flex items-center gap-1">
            <Icon
              name="ri:copyright-line"
              class="text-xs text-slate-600 dark:text-slate-400"
            />
            <p class="text-xs text-slate-600 dark:text-slate-400">
              若无特别说明，本文采用
              <a
                href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh"
                target="_blank"
                rel="noopener noreferrer"
                class="text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                CC BY-NC-SA 4.0
              </a>
              协议授权。
            </p>
          </div>

          <!-- 手机端 / 小程序 查看入口（一行文案 + 胶囊，悬浮显示码；小程序不可用只显示手机端） -->
          <div
            v-if="mobileQrEnabled || miniQrShown"
            class="mt-3 text-xs text-slate-600 dark:text-slate-400"
          >
            <div class="flex flex-wrap items-center gap-1">
              <Icon
                mode="svg"
                name="ri:qr-code-line"
                class="size-3.5 shrink-0 text-slate-500 dark:text-slate-400"
              />
              你也可以在
              <span
                v-if="mobileQrEnabled"
                class="relative inline-flex"
                @mouseenter="showQr('mobile')"
                @mouseleave="hideQrSoon()"
              >
                <button
                  data-glow="pill"
                  type="button"
                  class="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 transition-colors dark:border-blue-800/50 dark:bg-blue-900/20 dark:text-blue-300 cursor-pointer"
                >
                  <Icon mode="svg" name="ri:smartphone-line" class="size-3" />
                  手机浏览器
                </button>
                <div
                  v-if="hoverQr === 'mobile'"
                  class="absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 rounded-lg border border-gray-200 bg-white/95 p-1.5 shadow-md dark:border-gray-800 dark:bg-black/85"
                  @mouseenter="keepQr()"
                  @mouseleave="hideQrSoon()"
                >
                  <img
                    :src="articleQr"
                    alt="手机端查看二维码"
                    class="block size-28 max-w-none object-contain rounded-md"
                    loading="lazy"
                    decoding="async"
                  >
                </div>
              </span>
              <template v-if="mobileQrEnabled && miniQrShown">或</template>
              <span
                v-if="miniQrShown"
                class="relative inline-flex"
                @mouseenter="showQr('mini')"
                @mouseleave="hideQrSoon()"
              >
                <button
                  data-glow="pill"
                  type="button"
                  class="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 transition-colors dark:border-blue-800/50 dark:bg-blue-900/20 dark:text-blue-300 cursor-pointer"
                >
                  <img
                    :src="publicAsset('/icons/wechat.svg')"
                    class="size-3 shrink-0"
                    alt="微信小程序"
                  >
                  微信小程序
                </button>
                <div
                  v-if="hoverQr === 'mini' && miniQrShown"
                  class="absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 rounded-lg border border-gray-200 bg-white/95 p-1.5 shadow-md dark:border-gray-800 dark:bg-black/85"
                  @mouseenter="keepQr()"
                  @mouseleave="hideQrSoon()"
                >
                  <img
                    :src="miniQrUrl"
                    alt="小程序码"
                    class="block size-28 max-w-none object-contain rounded-md"
                    loading="lazy"
                    decoding="async"
                    @error="miniQrFailed = true"
                  >
                </div>
              </span>
              中查看此内容
            </div>
          </div>

          <!-- 相关地点：逐地点渲染胶囊，点击跳转到地图足迹视图并聚焦该地点 -->
          <MapEntryLinks
            v-if="content.travels?.length"
            :places="
              (content.travels ?? []).map((t) => ({ id: t.id, name: t.name }))
            "
            place-icon="ri:map-pin-line"
            title="作者在撰写此篇文章前，曾去过"
            class="mt-3"
          />
        </div>
      </div>

      <!-- 相关文章 -->
      <div
        v-if="relatedContentsPending"
        class="article-constrained flex items-center justify-center gap-2 py-4 text-muted-foreground"
      >
        <div
          class="animate-spin rounded-full h-4 w-4 border-b-2 border-primary"
        />
        <span class="text-sm">加载相关文章...</span>
      </div>
      <section
        v-if="relatedContents.length > 0"
        class="related-contents-section w-full opacity-0 translate-y-8 duration-300 ease-out article-constrained"
      >
        <h3
          class="text-xl font-semibold my-4 text-slate-900 dark:text-slate-100 h-max"
        >
          相关文章
        </h3>
        <div class="flex flex-wrap gap-4">
          <div
            v-for="relatedContent in relatedContents"
            :key="relatedContent.cid"
            data-glow
            class="flex-1 min-w-50 min-h-50 relative flex flex-col overflow-hidden rounded-lg border border-gray-200 dark:border-gray-800 transition-all duration-300"
          >
            <NuxtLink
              :to="`/content/${relatedContent.categories[0]?.slug || 'uncategorized'}/${relatedContent.slug}`"
              class="group flex flex-col size-full"
            >
              <div
                v-if="relatedContent.covers && relatedContent.covers.length > 0"
                class="absolute inset-0"
              >
                <img
                  :src="relatedContent.covers[0]?.url"
                  :alt="relatedContent.title"
                  class="object-cover group-hover:scale-[1.03] transition-transform duration-300 size-full"
                  loading="lazy"
                  decoding="async"
                >
              </div>
              <div
                v-else
                class="flex-1 flex items-center justify-center bg-gray-200 dark:bg-gray-800"
              >
                <span
                  class="text-4xl font-bold text-gray-400 dark:text-gray-600"
                  >{{
                    relatedContent.title ? relatedContent.title.charAt(0) : "?"
                  }}</span
                >
              </div>
              <div
                class="w-full px-4 py-2"
                :class="
                  relatedContent.covers && relatedContent.covers.length > 0
                    ? 'cover-backdrop text-white absolute bottom-[-0.1px]'
                    : 'bg-white/95 dark:bg-gray-900/95 backdrop-blur-md'
                "
              >
                <h4
                  class="font-semibold line-clamp-1"
                  :class="
                    relatedContent.covers && relatedContent.covers.length > 0
                      ? 'text-white'
                      : 'text-slate-900 dark:text-slate-100'
                  "
                >
                  {{ relatedContent.title }}
                </h4>
                <p
                  class="text-xs line-clamp-1"
                  :class="
                    relatedContent.covers && relatedContent.covers.length > 0
                      ? 'text-white/80'
                      : 'text-slate-600 dark:text-slate-400'
                  "
                >
                  {{ relatedContent.desc || "暂无描述" }}
                </p>
                <div
                  class="mt-0.5 text-xs"
                  :class="
                    relatedContent.covers && relatedContent.covers.length > 0
                      ? 'text-white/70'
                      : 'text-slate-500 dark:text-slate-500'
                  "
                >
                  {{ formatDate(relatedContent.created) }}
                </div>
              </div>
            </NuxtLink>
          </div>
        </div>
      </section>

      <!-- 评论区 -->
      <section
        v-if="commentEnabled"
        class="w-full opacity-0 translate-y-8 duration-300 ease-out animate-fade-in article-constrained comment-section"
      >
        <CommentList
          :content-id="content.cid"
          :load-all-comments="
            !!route.hash && route.hash.startsWith('#comment-')
          "
        />
      </section>
    </article>
  </div>
</template>

<style scoped>
/* 渐入动画基础类 */
.animate-fade-in {
  transition:
    opacity 0.6s cubic-bezier(0.4, 0, 0.2, 1),
    transform 0.6s cubic-bezier(0.4, 0, 0.2, 1);
}

.opacity-0 {
  opacity: 0;
}

.opacity-100 {
  opacity: 1;
}

.translate-y-0 {
  transform: translateY(0);
}

.translate-y-8 {
  transform: translateY(2rem);
}

.no-underline {
  text-decoration: none;
}

/* 封面和评论区约束宽度 */
.article-cover {
  width: 100%;
}

/* 实况照片容器样式 */
.live-photo-container {
  display: inline-block;
  width: 100%;
  height: auto;
}

.live-photo-wrapper {
  position: relative;
  overflow: hidden;
}

.live-photo-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: opacity 0.3s ease-in-out;
}

.live-photo-video {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
  transition: opacity 0.3s ease-in-out;
}

.live-photo-tip {
  position: absolute;
  top: 3px;
  left: 3px;
  text-align: center;
  z-index: 10;
  pointer-events: none;
}

.article-constrained {
  max-width: 56.25rem; /* 900px - same as max-w-225 */
  width: 100%;
  margin-left: auto;
  margin-right: auto;
}

/* 正文标题左侧的级别标志（H1–H6）：绝对定位不占布局，字号跟随标题本身；
   嵌在卡片/提示块/轮播说明里的标题不算正文标题，故排除（与 MarkdownBody 的标题排除规则一致） */
.article-body :deep(h1:not(.markdown-callout h1):not(.markdown-card h1):not(.swiper-slide-title h1):not(.markdown-repo h1)),
.article-body :deep(h2:not(.markdown-callout h2):not(.markdown-card h2):not(.swiper-slide-title h2):not(.markdown-repo h2)),
.article-body :deep(h3:not(.markdown-callout h3):not(.markdown-card h3):not(.swiper-slide-title h3):not(.markdown-repo h3)),
.article-body :deep(h4:not(.markdown-callout h4):not(.markdown-card h4):not(.swiper-slide-title h4):not(.markdown-repo h4)),
.article-body :deep(h5:not(.markdown-callout h5):not(.markdown-card h5):not(.swiper-slide-title h5):not(.markdown-repo h5)),
.article-body :deep(h6:not(.markdown-callout h6):not(.markdown-card h6):not(.swiper-slide-title h6):not(.markdown-repo h6)) {
  position: relative;
}

.article-body :deep(h1:not(.markdown-callout h1):not(.markdown-card h1):not(.swiper-slide-title h1):not(.markdown-repo h1))::before,
.article-body :deep(h2:not(.markdown-callout h2):not(.markdown-card h2):not(.swiper-slide-title h2):not(.markdown-repo h2))::before,
.article-body :deep(h3:not(.markdown-callout h3):not(.markdown-card h3):not(.swiper-slide-title h3):not(.markdown-repo h3))::before,
.article-body :deep(h4:not(.markdown-callout h4):not(.markdown-card h4):not(.swiper-slide-title h4):not(.markdown-repo h4))::before,
.article-body :deep(h5:not(.markdown-callout h5):not(.markdown-card h5):not(.swiper-slide-title h5):not(.markdown-repo h5))::before,
.article-body :deep(h6:not(.markdown-callout h6):not(.markdown-card h6):not(.swiper-slide-title h6):not(.markdown-repo h6))::before {
  content: var(--heading-level, "");
  position: absolute;
  right: 100%;
  top: 0;
  padding-right: 0.35em;
  font-size: 1em;
  font-weight: 700;
  line-height: inherit;
  color: rgb(148 163 184 / 0.55);
  pointer-events: none;
  user-select: none;
  white-space: nowrap;
}

.article-body :deep(h1:not(.markdown-callout h1):not(.markdown-card h1):not(.swiper-slide-title h1):not(.markdown-repo h1))::before {
  --heading-level: "H1";
}

.article-body :deep(h2:not(.markdown-callout h2):not(.markdown-card h2):not(.swiper-slide-title h2):not(.markdown-repo h2))::before {
  --heading-level: "H2";
}

.article-body :deep(h3:not(.markdown-callout h3):not(.markdown-card h3):not(.swiper-slide-title h3):not(.markdown-repo h3))::before {
  --heading-level: "H3";
}

.article-body :deep(h4:not(.markdown-callout h4):not(.markdown-card h4):not(.swiper-slide-title h4):not(.markdown-repo h4))::before {
  --heading-level: "H4";
}

.article-body :deep(h5:not(.markdown-callout h5):not(.markdown-card h5):not(.swiper-slide-title h5):not(.markdown-repo h5))::before {
  --heading-level: "H5";
}

.article-body :deep(h6:not(.markdown-callout h6):not(.markdown-card h6):not(.swiper-slide-title h6):not(.markdown-repo h6))::before {
  --heading-level: "H6";
}

/* 窄屏左侧没有空间摆放标志，直接隐藏 */
@media (max-width: 768px) {
  .article-body :deep(h1:not(.markdown-callout h1):not(.markdown-card h1):not(.swiper-slide-title h1):not(.markdown-repo h1))::before,
  .article-body :deep(h2:not(.markdown-callout h2):not(.markdown-card h2):not(.swiper-slide-title h2):not(.markdown-repo h2))::before,
  .article-body :deep(h3:not(.markdown-callout h3):not(.markdown-card h3):not(.swiper-slide-title h3):not(.markdown-repo h3))::before,
  .article-body :deep(h4:not(.markdown-callout h4):not(.markdown-card h4):not(.swiper-slide-title h4):not(.markdown-repo h4))::before,
  .article-body :deep(h5:not(.markdown-callout h5):not(.markdown-card h5):not(.swiper-slide-title h5):not(.markdown-repo h5))::before,
  .article-body :deep(h6:not(.markdown-callout h6):not(.markdown-card h6):not(.swiper-slide-title h6):not(.markdown-repo h6))::before {
    display: none;
  }
}
/* 目录样式 */
.toc-sidebar {
  position: relative;
}

.toc-nav {
  max-height: calc(100vh - 120px);
  overflow-y: auto;
  opacity: 0;
  transform: translateX(-20px);
  animation: toc-slide-in 0.5s ease-out forwards;
}

@keyframes toc-slide-in {
  from {
    opacity: 0;
    transform: translateX(-20px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

.toc-nav::-webkit-scrollbar {
  width: 4px;
}

.toc-nav::-webkit-scrollbar-track {
  background: transparent;
}

.toc-nav::-webkit-scrollbar-thumb {
  background: rgb(203 213 225);
  border-radius: 2px;
}

.dark .toc-nav::-webkit-scrollbar-thumb {
  background: rgb(71 85 105);
}

/* 响应式 */
@media (max-width: 768px) {
  .text-\[3em\] {
    font-size: 2em;
  }
}
</style>
