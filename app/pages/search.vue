<script setup lang="ts">
import { escapeHtml, escapeAttribute, decodeEntities } from "#shared/html";
import { optimizedImageUrl, responsiveImageSrcSet } from "#shared/image-url";
import { SEARCH_RESULT_TAKE } from "#shared/constants";
import { siteConfig } from "~~/site.config";
import { getEmojiByKey } from "~/utils/emoji";
import { publicAsset } from "~/utils/asset";
import type { HandledError } from "~/types/error";
import type { ContentSearchItem, SearchInputHandle, SearchResultItem, SearchType, SearchTypeConfig } from "~/types/apis/search";

const route = useRoute();
const router = useRouter();

// 使用全局站点设置
const { siteSettings } = useSiteSettings();
const siteName = computed(() => siteSettings.value?.siteName || siteConfig.site.name);

// 搜索关键词：初始值取自 URL 的 q。
const initialQ = (route.query.q as string) || "";
const searchKeyword = ref(initialQ);

// 搜索类别：初始值取自 URL 的 type（非法值回退为「文章」）。
// 类别配置同时驱动 Tab 与各类别文案。
const SEARCH_TYPE_CONFIG: SearchTypeConfig[] = [
  { value: "content", label: "文章", icon: "ri:article-line" },
  { value: "subscribe", label: "订阅和友链", icon: "ri:rss-line" },
  { value: "comment", label: "评论", icon: "ri:chat-3-line" },
  { value: "subscribepost", label: "订阅文章", icon: "ri:newspaper-line" },
];

const initialType = (route.query.type as SearchType) || "content";
const searchType = ref<SearchType>(SEARCH_TYPE_CONFIG.some(t => t.value === initialType) ? initialType : "content");

// 顶层 await 维持异步 setup：切页时机（瓦片盖满 / 旧页淡出完成）由路由守卫控制。
// 无 q 时不发空查询，下方 useFetch 的 immediate=false 不挂起；await useFadeOutOnNavigate() 保持异步形态。
if (!initialQ) {
  await useFadeOutOnNavigate();
}

// 搜索结果
const { data, pending, error, refresh } = await useFetch("/api/search", {
  headers: getInternalRequestHeaders(),
  query: {
    q: searchKeyword,
    type: searchType,
  },
  // 仅带 q 进入时初始化查询（真实请求同时挂起 Suspense 让旧页渐出）；
  // 无 q 进入时不发空查询——渐出已由上方的人为挂起保证。
  immediate: !!initialQ,
  // 禁用 query 自动响应式，改由下方 watch + debounce 手动 refresh 控制，
  // 否则 useFetch 自动触发与手动 refresh 会重复请求，导致布局抖动
  watch: false,
  // 标记错误已处理，避免全局 toast 重复提示
  onResponseError({ error: fetchError }) {
    (fetchError as Error & HandledError).__handled__ = true;
  },
});

const results = computed<SearchResultItem[]>(() => {
  const d = data.value;
  return d && "data" in d ? (d.data.results as SearchResultItem[]) || [] : [];
});
const total = computed(() => {
  const d = data.value;
  return d && "data" in d ? d.data.total || 0 : 0;
});

// 结果项唯一 key（各类型主键字段不同）
function itemKey(item: SearchResultItem): string {
  switch (item.type) {
    case "content":
      return `content-${item.cid}`;
    case "subscribe":
      return `subscribe-${item.kind}-${item.id}`;
    case "comment":
      return `comment-${item.coid}`;
    case "subscribepost":
      return `subscribepost-${item.id}`;
  }
}

// 详情页链接：详情 API 按 slug 精确查，故 slug 缺失一律不可点。
// 分类段：有 slug 用之；无 categoryName 说明文章本就无分类，走 uncategorized 分支（API 支持）；
// 有 categoryName 却无 slug（分类 slug 缺失）则无有效 URL，不可点。
function resolveLink(content: Pick<ContentSearchItem, "slug" | "categorySlug" | "categoryName">) {
  if (!content.slug) return null;
  if (content.categorySlug) return `/content/${content.categorySlug}/${content.slug}`;
  if (!content.categoryName) return `/content/uncategorized/${content.slug}`;
  return null;
}

// 取 API 返回的已净化关键词（后端去掉了 html 特殊字符等），用于客户端高亮，
// 避免用户输入含被剥字符时标题/描述高亮与正文摘要高亮不一致。
const sanitizedKeyword = computed(() => {
  const d = data.value;
  return (d && "data" in d && d.data.query) || searchKeyword.value;
});

// 分页：接口单次最多返回 SEARCH_RESULT_TAKE(50) 条，这里客户端按页切分
const RESULT_PAGE_SIZE = 6;
const initialPageRaw = Number.parseInt((route.query.page as string) || "", 10);
const currentPage = ref(initialPageRaw > 0 ? initialPageRaw : 1);
const totalPages = computed(() => Math.max(1, Math.ceil(results.value.length / RESULT_PAGE_SIZE)));
// 路由同步（地址栏直改 / 浏览器前进后退）期间跳过 ref watcher 的副作用
let applyingRoute = false;
const pagedResults = computed(() => {
  const safePage = Math.min(currentPage.value, totalPages.value);
  const start = (safePage - 1) * RESULT_PAGE_SIZE;
  return results.value.slice(start, start + RESULT_PAGE_SIZE);
});
// 页码窗口最多 5 个，随当前页滑动（分页条的 visiblePages 留在 PaginationNav 组件）
// 关键词/类别/page 变化时重挂载卡片，重新播放 v-scroll-reveal 渐入
const resultsRenderKey = computed(() => `${searchType.value}|${currentPage.value}|${sanitizedKeyword.value}`);

watch(
  [totalPages, currentPage, pending],
  ([total, page, isLoading]) => {
    // 路由切换中 / 新结果加载中，totalPages 仍是旧查询的，先不钳制
    if (applyingRoute || isLoading) return;
    if (page > total) {
      currentPage.value = total;
      if (import.meta.client) nextTick(() => syncSearchUrl("replace"));
    }
  },
  { immediate: true },
);

function goToPage(target: number) {
  const next = Math.min(totalPages.value, Math.max(1, target));
  if (next === currentPage.value) return;
  currentPage.value = next;
  syncSearchUrl();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// 相对时间（formatDate）依赖 now，SSR 与客户端各算一次虽极少跨天，但统一加 isHydrated 门控保持一致性
const isHydrated = ref(false);

// 页面元数据
usePageSeo({
  title: computed(() => `${searchKeyword.value ? `"${searchKeyword.value}" 的搜索结果` : "搜索"} - ${siteName.value}`),
  description: siteConfig.seo.pages.search.description,
  keywords: siteConfig.seo.pages.search.keywords,
});

// 搜索防抖：输入框每次按键都触发 watch，直接 refresh 会逐字符打 DB LIKE，造成布局抖动；
// 这里 300ms 防抖合并连续输入。回车走 handleSearch 的即时 refresh。
// isDebouncing 标记「防抖待发」窗口：关键词已变但 refresh 尚未触发，期间 useFetch 的 pending 仍为 false、
// data 仍存上次结果。若不标记，模板会先用新关键词渲染旧结果（或「没找到」），300ms 后才切到「搜索中」。
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
const isDebouncing = ref(false);
function debouncedRefresh() {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
  isDebouncing.value = true;
  searchDebounceTimer = setTimeout(() => {
    isDebouncing.value = false;
    // URL 与搜索一起在防抖沉淀后更新：只把「最终关键词」push 进历史，避免逐键压历史
    syncSearchUrl();
    refresh();
  }, 300);
}

// URL 同步：把当前 q/type/page 写入地址栏（仅非默认 type、page>1 才携带，保持链接干净）。
// 用 router.push 让每次 query 变化都进入浏览历史，浏览器后退/前进可在关键词、类别与页码间导航；
// vue-router 对相同 query 的 push 会判重（duplicated）忽略，不会重复压入历史。
function syncSearchUrl(mode: "push" | "replace" = "push") {
  const q = searchKeyword.value.trim();
  const type = searchType.value;
  const query: Record<string, string> = {};
  if (q) query.q = q;
  if (type !== "content") query.type = type;
  if (currentPage.value > 1) query.page = String(currentPage.value);
  if (mode === "replace") router.replace({ path: "/search", query });
  else router.push({ path: "/search", query });
}

// 监听搜索关键词变化：输入即搜（useFetch 的 watch:false 已禁用自动响应，由这里手动触发；防抖合并连续输入）。
// URL 的 push 也收在 debouncedRefresh 的防抖回调里做，只把「沉淀后的关键词」写进地址栏并进入历史，避免逐键压历史。
watch(
  () => searchKeyword.value,
  newVal => {
    if (applyingRoute) return;
    currentPage.value = 1;
    const q = newVal.trim();
    if (q) {
      debouncedRefresh();
    } else {
      // 关键词清空：取消排队中的防抖刷新（否则其会用空关键词触发一次 400 请求），并立即移除 URL 里的 q（保留 type）
      if (searchDebounceTimer) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
      }
      isDebouncing.value = false;
      syncSearchUrl();
    }
  },
);

// 监听类别切换：同步 URL（push 进历史）并立即搜索（Tab 点击不防抖）
watch(
  () => searchType.value,
  (newType, oldType) => {
    if (newType === oldType || applyingRoute) return;
    currentPage.value = 1;
    // 取消排队中的防抖刷新：避免其用旧关键词覆盖 URL / 再触发一次旧关键词搜索
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    isDebouncing.value = false;
    syncSearchUrl();
    if (searchKeyword.value.trim()) {
      refresh();
    }
  },
);

// 监听 URL 变化：地址栏直改 / 搜索页内右键「站内搜索」push 同路由 / 浏览器前进后退时，
// 把 q/type/page 同步回状态；q/type 变化时直接 refresh（绕过防抖与 URL 回写）。
watch(
  () => route.fullPath,
  () => {
    if (route.path !== "/search") return;
    const urlQ = (route.query.q as string) || "";
    const rawType = (route.query.type as SearchType) || "content";
    const urlType = SEARCH_TYPE_CONFIG.some(t => t.value === rawType) ? rawType : "content";
    const rawPage = Number.parseInt((route.query.page as string) || "", 10);
    const urlPage = rawPage > 0 ? rawPage : 1;
    const qChanged = urlQ !== searchKeyword.value;
    const typeChanged = urlType !== searchType.value;
    // q/type 变化时 totalPages 仍是旧结果，不能拿它钳制新 URL 的页码（等新结果回来由 totalPages watcher 处理）
    const pageTarget = qChanged || typeChanged ? urlPage : Math.min(urlPage, totalPages.value);
    const pageChanged = pageTarget !== currentPage.value;
    if (!qChanged && !typeChanged && !pageChanged && urlPage === pageTarget) return;

    applyingRoute = true;
    searchKeyword.value = urlQ;
    searchType.value = urlType;
    currentPage.value = pageTarget;
    // 等 ref 触发的 watcher 队列（含本轮后续微任务）跑完再解除
    setTimeout(() => {
      applyingRoute = false;
    }, 0);

    if (qChanged || typeChanged) {
      if (searchDebounceTimer) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
      }
      isDebouncing.value = false;
      if (urlQ.trim()) {
        refresh();
      }
    }
    if (!qChanged && !typeChanged && urlPage !== pageTarget) {
      nextTick(() => syncSearchUrl("replace"));
    }
  },
);

// FloatingInput 通过 defineExpose 暴露 focus()，onMounted 时自动聚焦
const searchInputRef = useTemplateRef<SearchInputHandle>("searchInputRef");

onMounted(() => {
  isHydrated.value = true;
  searchInputRef.value?.focus();
});

// 离开搜索页时清理防抖定时器：否则 debouncedRefresh 会在组件卸载后仍触发
// router.push 把用户拽回 /search（router 是全局单例，push 照样生效）。
onBeforeUnmount(() => {
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
});

// 执行搜索（与 watch 同步，仅在回车时手动触发刷新；回车是明确的搜索动作，URL 同步 + refresh 即时走）
function handleSearch() {
  if (searchKeyword.value.trim()) {
    // 取消可能排队中的防抖刷新：回车走即时 refresh，不应再被延迟定时器二次触发，
    // 否则既重复请求，也会让 isDebouncing 状态与实际请求错乱。
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    isDebouncing.value = false;
    syncSearchUrl();
    refresh();
  }
}

// 回车搜索
function handleKeydown(event: KeyboardEvent) {
  // IME 合成态（中文输入法选字）的回车是 composition 的一部分，不应触发搜索
  if (event.key === "Enter" && !event.isComposing) {
    handleSearch();
  }
}

// 格式化日期
function formatDate(date: string | Date) {
  const d = typeof date === "string" ? new Date(date) : date;
  // 水合前用 UTC 绝对日期，避免 SSR 与客户端相对时间在边界处不一致
  if (!isHydrated.value) {
    return formatAbsoluteDate(d);
  }
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const weeks = Math.floor(days / 7);
  const months = Math.floor(days / 30);
  const years = Math.floor(days / 365);

  if (days === 0) return "今天";
  if (days === 1) return "昨天";
  if (years > 0) return `${years}年前`;
  if (months > 0) return `${months}个月前`;
  if (weeks > 0) return `${weeks}周前`;
  return `${days}天前`;
}

// 高亮关键词
function highlightKeyword(text: string, keyword: string) {
  if (!keyword || !text) return escapeHtml(text || "");
  // 先在「原始未转义文本」上求命中区间，再对原始文本 escapeHtml 并给命中区间包 <mark>。
  // 旧实现把高亮正则作用在 escapeHtml 后的文本上：搜 "&" 会命中 &amp; 里的 &、把实体拆成
  // "&(高亮)+amp;" 渲染出多余字面量；搜含 &<>"' 的关键词则因转义后无字面串而静默失效。
  const lowerText = text.toLowerCase();
  const lowerKeyword = keyword.toLowerCase();
  const ranges: [number, number][] = [];
  let idx = 0;
  while ((idx = lowerText.indexOf(lowerKeyword, idx)) !== -1) {
    ranges.push([idx, idx + keyword.length]);
    idx += keyword.length;
  }
  if (ranges.length === 0) return escapeHtml(text);

  let out = "";
  let cursor = 0;
  for (const [start, end] of ranges) {
    out += escapeHtml(text.slice(cursor, start));
    out += `<mark class="bg-yellow-200 dark:bg-yellow-800 rounded px-0.5">${escapeHtml(text.slice(start, end))}</mark>`;
    cursor = end;
  }
  out += escapeHtml(text.slice(cursor));
  return out;
}

// 评论内容：同时处理表情解析与关键词高亮。
// emoji placeholder 在原文上精确匹配，高亮在原文上求区间，两者互补不干扰。
// 实现：先把 emoji placeholder 替换为占位符（如 __EMOJI_0__），在纯文本上高亮，再还原 img。
function renderCommentContent(content: string, keyword: string) {
  if (!content) return "";

  // 提取所有 emoji placeholder 并替换为临时占位符
  const emojiMap = new Map<string, string>();
  let counter = 0;
  const textWithoutEmoji = content.replace(/:\[([^\]]+)\]/g, (match, key) => {
    const found = getEmojiByKey(key);
    if (!found) return match; // 不识别的保留原文
    const placeholder = `__EMOJI_${counter}__`;
    emojiMap.set(
      placeholder,
      `<img src="${escapeAttribute(publicAsset(found.path))}" alt="${escapeAttribute(found.name)}" class="inline-emoji" style="width:1.6em;height:1.6em;display:inline-block;vertical-align:middle;margin:0 2px;" />`,
    );
    counter++;
    return placeholder;
  });

  // 在纯文本上高亮关键词
  let result = highlightKeyword(textWithoutEmoji, keyword);

  // 还原 emoji img
  for (const [placeholder, html] of emojiMap) {
    result = result.split(placeholder).join(html);
  }

  return result;
}

// 提取外链域名（订阅源/友链/订阅文章结果展示用）
function formatUrl(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

// RSS 摘要可能带 HTML 标签与实体，先转为纯文本再高亮，避免结果页露出 <p>/&#8230; 字面量
function plainText(raw: string) {
  const noTags = raw.replace(/<[^>]*>/g, " ");
  const decoded = decodeEntities(noTags).replace(/&#(x?)([0-9a-fA-F]+);/g, (match, hex, code) => {
    const n = Number.parseInt(code, hex ? 16 : 10);
    return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
  });
  return decoded.replace(/\s+/g, " ").trim();
}

// 各类别文案：搜索框 placeholder / aria-label / 结果计数 / 空状态名词
const searchPlaceholder = computed(() => {
  switch (searchType.value) {
    case "subscribe":
      return "搜索订阅源或友链名称、链接...";
    case "comment":
      return "搜索评论内容、评论者...";
    case "subscribepost":
      return "搜索订阅文章标题、摘要...";
    default:
      return "搜索文章标题、内容...";
  }
});

const searchAriaLabel = computed(() => {
  switch (searchType.value) {
    case "subscribe":
      return "搜索订阅源或友链名称、链接";
    case "comment":
      return "搜索评论内容、评论者";
    case "subscribepost":
      return "搜索订阅文章标题、摘要";
    default:
      return "搜索文章标题、内容";
  }
});

const resultCountSuffix = computed(() => {
  switch (searchType.value) {
    case "subscribe":
      return "条相关订阅或友链";
    case "comment":
      return "条相关评论";
    case "subscribepost":
      return "条相关订阅文章";
    default:
      return "篇相关文章";
  }
});

const emptyNoun = computed(() => {
  switch (searchType.value) {
    case "subscribe":
      return "订阅或友链";
    case "comment":
      return "评论";
    case "subscribepost":
      return "订阅文章";
    default:
      return "文章";
  }
});
</script>

<template>
  <div class="max-w-3xl mx-auto">
    <!-- 页面标题 -->
    <header v-scroll-reveal class="mb-8">
      <h1 class="text-[3em] font-extrabold mb-4">搜索</h1>

      <!-- 搜索框 -->
      <div data-glow="field" class="rounded-lg">
        <FloatingInput
          id="search-input"
          ref="searchInputRef"
          v-model="searchKeyword"
          leading-icon="ri:search-line"
          :label="searchPlaceholder"
          :aria-label="searchAriaLabel"
          :hover-border="false"
          class="block rounded-lg pr-12"
          @keydown="handleKeydown"
        >
          <template #trailing>
            <Button
              v-if="searchKeyword"
              variant="ghost"
              size="icon"
              aria-label="清除搜索内容"
              @click="
                searchKeyword = '';
                handleSearch();
              "
            >
              <Icon name="ri:close-line" aria-hidden="true" class="size-4" />
            </Button>
          </template>
        </FloatingInput>
      </div>
    </header>

    <!-- 类别 Tab：文章 / 订阅和友链 / 评论 / 订阅文章 -->
    <nav v-scroll-reveal class="mb-8" aria-label="搜索类别">
      <div class="flex flex-wrap gap-2" role="tablist">
        <button
          v-for="t in SEARCH_TYPE_CONFIG"
          :key="t.value"
          type="button"
          role="tab"
          :aria-selected="searchType === t.value"
          :data-glow="searchType === t.value ? 'solid-pill' : 'pill'"
          :class="[
            'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm transition-all cursor-pointer',
            searchType === t.value
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-muted text-muted-foreground hover:bg-muted/70 hover:text-foreground',
          ]"
          @click="searchType = t.value"
        >
          <Icon :name="t.icon" class="size-4" aria-hidden="true" />
          {{ t.label }}
        </button>
      </div>
    </nav>

    <!-- 搜索结果 -->
    <div v-if="searchKeyword" v-scroll-reveal role="status" aria-live="polite" aria-atomic="true">
      <!-- 加载状态（含防抖待发窗口：关键词已变但 refresh 尚未触发） -->
      <div v-if="pending || isDebouncing" aria-hidden="true">
        <!-- 文章：与结果一致的 2 列封面卡 -->
        <div v-if="searchType === 'content'" class="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div
            v-for="i in 6"
            :key="`skel-content-${i}`"
            class="flex h-80 flex-col overflow-hidden rounded-[15px] border border-slate-200 dark:border-gray-700"
          >
            <div class="min-h-0 flex-1 animate-pulse bg-linear-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900" />
            <div class="space-y-2 p-4">
              <div class="h-4 w-3/4 animate-pulse rounded bg-muted" />
              <div class="h-3 w-1/2 animate-pulse rounded bg-muted" />
            </div>
          </div>
        </div>

        <!-- 订阅和友链：与结果一致的 2 列卡片（头部 + 底部域名条） -->
        <div v-else-if="searchType === 'subscribe'" class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div
            v-for="i in 6"
            :key="`skel-subscribe-${i}`"
            class="flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-gray-700/70"
          >
            <div class="flex items-center gap-3.5 p-4 pb-3">
              <div class="size-10 shrink-0 animate-pulse rounded-xl bg-muted" />
              <div class="min-w-0 flex-1 space-y-2">
                <div class="h-4 w-2/3 animate-pulse rounded bg-muted" />
                <div class="h-3 w-1/3 animate-pulse rounded bg-muted" />
              </div>
            </div>
            <div class="flex items-center gap-2 border-t border-gray-100 px-4 py-2.5 dark:border-gray-700/60">
              <div class="h-3 w-1/3 animate-pulse rounded bg-muted" />
              <div class="ml-auto size-4 animate-pulse rounded bg-muted" />
            </div>
          </div>
        </div>

        <!-- 评论：与结果一致的行式气泡卡 -->
        <div v-else-if="searchType === 'comment'" class="space-y-4">
          <div v-for="i in 6" :key="`skel-comment-${i}`" class="rounded-2xl border border-slate-200 p-4 sm:p-5 dark:border-gray-700/70">
            <div class="flex gap-3.5">
              <div class="size-10 shrink-0 animate-pulse rounded-full bg-muted" />
              <div class="min-w-0 flex-1">
                <div class="mb-2 flex items-center gap-2">
                  <div class="h-4 w-16 animate-pulse rounded bg-muted" />
                  <div class="h-3 w-20 animate-pulse rounded bg-muted" />
                </div>
                <div class="h-14 animate-pulse rounded-2xl rounded-tl-md bg-muted" />
              </div>
            </div>
          </div>
        </div>

        <!-- 订阅文章：与结果一致的行式卡片（来源行 + 标题 + 摘要） -->
        <div v-else class="space-y-4">
          <div
            v-for="i in 6"
            :key="`skel-subscribepost-${i}`"
            class="rounded-xl border border-slate-200 p-4 pl-5 sm:p-5 sm:pl-6 dark:border-gray-700/70"
          >
            <div class="mb-2 flex items-center gap-2">
              <div class="size-5 shrink-0 animate-pulse rounded-full bg-muted" />
              <div class="h-3 w-20 animate-pulse rounded bg-muted" />
              <div class="h-3 w-16 animate-pulse rounded bg-muted" />
              <div class="ml-auto size-4 shrink-0 animate-pulse rounded bg-muted" />
            </div>
            <div class="h-5 w-11/12 animate-pulse rounded bg-muted" />
            <div class="mt-1.5 h-4 w-full animate-pulse rounded bg-muted" />
            <div class="mt-1.5 h-4 w-4/5 animate-pulse rounded bg-muted" />
          </div>
        </div>
      </div>

      <div v-else-if="error" class="py-20 text-center">
        <Icon name="lucide:alert-circle" aria-hidden="true" class="size-12 text-destructive mx-auto mb-4" />
        <h2 class="text-xl font-bold mb-2">搜索失败</h2>
        <p class="text-muted-foreground">请稍后再试</p>
      </div>

      <!-- 无结果 -->
      <div v-else-if="total === 0" class="py-20 text-center">
        <Icon name="ri:search-line" aria-hidden="true" class="size-16 text-muted-foreground/30 mx-auto mb-4" />
        <p class="text-muted-foreground">
          没有找到与 "<span class="font-medium text-foreground">{{ searchKeyword }}</span
          >" 相关的{{ emptyNoun }}
        </p>
      </div>

      <!-- 结果列表 -->
      <div v-else>
        <p class="text-sm text-muted-foreground mb-4">
          找到 <span class="font-bold text-foreground">{{ total }}</span> {{ resultCountSuffix }}
          <template v-if="total >= SEARCH_RESULT_TAKE">（单次搜索最多显示前 {{ SEARCH_RESULT_TAKE }} 条）</template>
        </p>

        <div :key="resultsRenderKey">
          <!-- ======== 文章：封面文章卡片 ======== -->
          <div v-if="searchType === 'content'" class="grid grid-cols-1 md:grid-cols-2 gap-5">
            <template v-for="(item, index) in pagedResults" :key="itemKey(item)">
              <article
                v-if="item.type === 'content'"
                v-scroll-reveal="{ delay: index * 70 }"
                data-glow
                class="group relative flex flex-col h-80 overflow-hidden rounded-[15px] border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 transition-all duration-300"
              >
                <!-- 整卡点击层（无有效链接时不渲染） -->
                <NuxtLink
                  v-if="resolveLink(item)"
                  :to="resolveLink(item)!"
                  class="absolute inset-0 z-10"
                  :aria-label="`查看文章：${item.title}`"
                />

                <!-- 封面区：占满信息区以上的剩余空间，有无封面布局一致 -->
                <div class="relative min-h-0 flex-1 overflow-hidden">
                  <img
                    v-if="item.covers?.length"
                    :src="optimizedImageUrl(item.covers[0]?.url, 960)"
                    :srcset="responsiveImageSrcSet(item.covers[0]?.url) || undefined"
                    sizes="(max-width: 768px) 92vw, 372px"
                    :alt="item.title"
                    loading="lazy"
                    decoding="async"
                    class="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                  />
                  <div
                    v-else
                    class="flex h-full w-full items-center justify-center bg-linear-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900"
                  >
                    <span class="text-6xl font-bold text-slate-300 dark:text-slate-600">{{ item.title.charAt(0) }}</span>
                  </div>

                  <!-- 多封面角标 -->
                  <div
                    v-if="item.many_covers && (item.covers?.length ?? 0) > 1"
                    class="absolute top-3 right-3 z-5 flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-xs font-medium text-white backdrop-blur-sm"
                  >
                    <Icon name="ri-gallery-line" class="size-3.5" aria-hidden="true" />
                    <span>+{{ (item.covers?.length ?? 1) - 1 }}</span>
                  </div>
                  <!-- 关联地点角标 -->
                  <div
                    v-if="(item.travelCount ?? 0) > 0"
                    :class="item.many_covers && (item.covers?.length ?? 0) > 1 ? 'top-11' : 'top-3'"
                    class="absolute right-3 z-5 flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-xs font-medium text-white backdrop-blur-sm"
                  >
                    <Icon name="ri:map-pin-line" class="size-3.5" aria-hidden="true" />
                    <span>{{ item.travelCount }}</span>
                  </div>
                </div>

                <!-- 文章信息 -->
                <div class="relative z-5 flex flex-col px-5 pb-3 pt-3">
                  <h3
                    class="text-[1.25em] font-extrabold leading-snug line-clamp-2 text-slate-900 dark:text-slate-100 transition-colors group-hover:text-blue-600 dark:group-hover:text-blue-400"
                    v-html="highlightKeyword(item.title, sanitizedKeyword)"
                  />
                  <p
                    v-if="item.highlight"
                    class="mt-1.5 text-[0.8em] leading-relaxed text-slate-600 dark:text-slate-400 line-clamp-2"
                    v-html="item.highlight"
                  />
                  <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.75em] text-slate-500 dark:text-slate-400">
                    <span class="flex items-center gap-1">
                      <Icon name="ri-time-line" class="size-3.5" aria-hidden="true" />
                      {{ formatDate(item.updateTime || item.createTime) }}
                    </span>
                    <span v-if="item.categoryName" class="flex items-center gap-1">
                      <Icon name="ri-folder-line" class="size-3.5" aria-hidden="true" />
                      {{ item.categoryName }}
                    </span>
                    <span v-if="(item.commentsNum ?? 0) > 0" class="flex items-center gap-1">
                      <Icon name="ri-chat-2-line" class="size-3.5" aria-hidden="true" />
                      {{ item.commentsNum }}
                    </span>
                    <span v-if="item.like_num > 0" class="flex items-center gap-1">
                      <Icon name="ri-heart-3-line" class="size-3.5" aria-hidden="true" />
                      {{ item.like_num }}
                    </span>
                  </div>
                </div>
              </article>
            </template>
          </div>

          <!-- ======== 订阅和友链：友链卡片 ======== -->
          <div v-else-if="searchType === 'subscribe'" class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <template v-for="(item, index) in pagedResults" :key="itemKey(item)">
              <article
                v-if="item.type === 'subscribe'"
                v-scroll-reveal="{ delay: index * 70 }"
                data-glow
                class="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-gray-700/70 bg-white dark:bg-slate-800/60 transition-all duration-300"
              >
                <!-- 整卡点击层：订阅源进站内文章页，友链直达外站 -->
                <NuxtLink
                  v-if="item.kind === 'subscribe'"
                  :to="`/subscribes?source=${item.id}`"
                  class="absolute inset-0 z-10"
                  :aria-label="`查看订阅源：${item.name}`"
                />
                <a
                  v-else
                  :href="item.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="absolute inset-0 z-10"
                  :aria-label="`访问友链：${item.name}`"
                />

                <!-- 头部：头像 + 名称/描述；无描述时标题与头像垂直居中 -->
                <div class="flex gap-3.5 p-4 pb-3" :class="item.desc ? 'items-start' : 'items-center'">
                  <div
                    class="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-700 text-base font-bold text-slate-500 dark:text-slate-300"
                  >
                    <img
                      v-if="item.avatar"
                      :src="item.avatar"
                      :alt="item.name"
                      loading="lazy"
                      class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <span v-else>{{ item.name.charAt(0).toUpperCase() }}</span>
                  </div>
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                      <h3
                        class="min-w-0 flex-1 truncate text-[1em] font-semibold text-slate-900 dark:text-slate-100 transition-colors group-hover:text-blue-600 dark:group-hover:text-blue-400"
                        v-html="highlightKeyword(item.name, sanitizedKeyword)"
                      />
                      <span
                        class="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[0.68rem] font-medium"
                        :class="
                          item.kind === 'subscribe'
                            ? 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-700/60 dark:text-slate-300'
                        "
                      >
                        <Icon :name="item.kind === 'subscribe' ? 'ri:rss-line' : 'ri:link'" class="size-3" aria-hidden="true" />
                        {{ item.kind === "subscribe" ? "订阅源" : "友链" }}
                      </span>
                    </div>
                    <p
                      v-if="item.desc"
                      class="mt-1 text-[0.8em] text-slate-500 dark:text-slate-400 line-clamp-2"
                      v-html="highlightKeyword(item.desc, sanitizedKeyword)"
                    />
                  </div>
                </div>

                <!-- 底部域名条 -->
                <div
                  class="mt-auto flex items-center justify-between gap-2 border-t border-gray-100 dark:border-gray-700/60 px-4 py-2.5 text-[0.78em] text-slate-500 dark:text-slate-400"
                >
                  <span class="flex min-w-0 items-center gap-1.5">
                    <Icon name="ri:global-line" class="size-3.5 shrink-0" aria-hidden="true" />
                    <span class="truncate">{{ formatUrl(item.url) }}</span>
                  </span>
                  <Icon name="ri:arrow-right-up-line" class="size-4 shrink-0" aria-hidden="true" />
                </div>
              </article>
            </template>
          </div>

          <!-- ======== 评论：气泡评论卡片 ======== -->
          <div v-else-if="searchType === 'comment'" class="space-y-4">
            <template v-for="(item, index) in pagedResults" :key="itemKey(item)">
              <article
                v-if="item.type === 'comment'"
                v-scroll-reveal="{ delay: index * 70 }"
                data-glow
                class="group relative rounded-2xl border border-slate-200 dark:border-gray-700/70 bg-white dark:bg-slate-800/50 p-4 sm:p-5 transition-all duration-300"
              >
                <div class="flex gap-3.5">
                  <Avatar class="size-10 shrink-0">
                    <AvatarImage v-if="item.avatar" :src="item.avatar" :alt="item.name" />
                    <AvatarFallback>{{ item.name.charAt(0).toUpperCase() }}</AvatarFallback>
                  </Avatar>
                  <div class="min-w-0 flex-1">
                    <div class="mb-2 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span class="text-sm font-semibold text-slate-900 dark:text-slate-100">{{ item.name }}</span>
                      <span>{{ formatDate(item.createTime) }}</span>
                    </div>
                    <!-- 评论气泡 -->
                    <div
                      class="rounded-2xl rounded-tl-md bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-700 wrap-break-word dark:bg-slate-800/80 dark:text-slate-300"
                      v-html="renderCommentContent(item.content, sanitizedKeyword)"
                    />
                    <div v-if="item.articleTitle" class="mt-3 flex min-w-0 items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                      <Icon name="ri:article-line" class="size-3.5 shrink-0" aria-hidden="true" />
                      <NuxtLink v-if="item.articleUrl" :to="item.articleUrl" class="truncate text-inherit hover:underline">
                        {{ item.articleTitle }}
                      </NuxtLink>
                      <span v-else class="truncate">{{ item.articleTitle }}</span>
                    </div>
                  </div>
                </div>
              </article>
            </template>
          </div>

          <!-- ======== 订阅文章：订阅源文章卡片 ======== -->
          <div v-else-if="searchType === 'subscribepost'" class="space-y-4">
            <template v-for="(item, index) in pagedResults" :key="itemKey(item)">
              <article
                v-if="item.type === 'subscribepost'"
                v-scroll-reveal="{ delay: index * 70 }"
                data-glow
                class="group relative overflow-hidden rounded-xl border border-slate-200 dark:border-gray-700/70 bg-white dark:bg-slate-800/40 p-4 pl-5 sm:p-5 sm:pl-6 transition-all duration-300"
              >
                <span class="absolute inset-y-0 left-0 w-0.75 bg-blue-500/60 dark:bg-blue-400/60" aria-hidden="true" />
                <div class="flex items-start gap-4 md:gap-3">
                  <div class="min-w-0 flex-1">
                    <div class="mb-2 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <Avatar class="size-5 shrink-0">
                        <AvatarImage v-if="item.subscribeAvatar" :src="item.subscribeAvatar" :alt="item.subscribeName" />
                        <AvatarFallback class="text-[0.65rem]">{{ item.subscribeName.charAt(0).toUpperCase() }}</AvatarFallback>
                      </Avatar>
                      <span class="truncate font-medium text-slate-700 dark:text-slate-300">{{ item.subscribeName }}</span>
                      <span v-if="item.author" class="truncate">· {{ item.author }}</span>
                      <span v-if="item.pubDate" class="shrink-0">{{ formatDate(item.pubDate) }}</span>
                    </div>
                    <a v-if="item.link" :href="item.link" target="_blank" rel="noopener noreferrer" class="block">
                      <h3
                        class="text-[1.05em] font-semibold text-slate-900 dark:text-slate-100 transition-colors group-hover:text-blue-600 dark:group-hover:text-blue-400 line-clamp-2"
                        v-html="highlightKeyword(plainText(item.title), sanitizedKeyword)"
                      />
                    </a>
                    <h3
                      v-else
                      class="text-[1.05em] font-semibold text-slate-900 dark:text-slate-100 line-clamp-2"
                      v-html="highlightKeyword(plainText(item.title), sanitizedKeyword)"
                    />
                    <p
                      v-if="item.description"
                      class="mt-1.5 text-sm text-slate-600 dark:text-slate-400 line-clamp-2"
                      v-html="highlightKeyword(plainText(item.description), sanitizedKeyword)"
                    />
                  </div>
                  <SubscribeCover :cover="item.cover" :title="item.title" :href="item.link" />
                  <a
                    v-if="item.link"
                    :href="item.link"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="mt-1 shrink-0 text-slate-500 transition-colors hover:text-blue-600 dark:text-slate-500 dark:hover:text-blue-400"
                    :title="item.title"
                  >
                    <Icon name="lucide:external-link" class="size-5" aria-hidden="true" />
                  </a>
                </div>
              </article>
            </template>
          </div>
        </div>

        <!-- 分页 -->
        <PaginationNav class="mt-8" aria-label="搜索结果分页" :page="currentPage" :total-pages="totalPages" @change="goToPage" />
      </div>
    </div>

    <!-- 空状态 -->
    <div v-else v-scroll-reveal class="py-20 text-center">
      <Icon name="ri:search-line" class="size-16 text-muted-foreground/30 mx-auto mb-4" />
      <p class="text-muted-foreground">输入关键词开始搜索</p>
    </div>
  </div>
</template>
