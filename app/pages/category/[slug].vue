<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { CONTENT_PAGE_SIZE_DEFAULT, RSS_LINK_TYPE } from "#shared/constants";
import { siteConfig } from "~~/site.config";
import { isPageTransitionActive } from "~/composables/usePageTransitionState";
import { prefersReducedMotion } from "~/composables/useReducedMotion";
import { instantRevealElements } from "~/utils/instantReveal";
import type { WaterfallItem } from "~/types/components/waterfall";

const route = useRoute();
const router = useRouter();
// slug 取自 route.params：分类页每次导航重挂载（顶层 await useFetch → 异步 setup → Suspense 重新挂载），
// 保留 computed 供多处响应式读取（isPhotoCategory / waterfallItems / 翻页守卫等）。
const slug = computed(() => route.params.slug as string);

// apiSlug 仅在 setup 初始化（=当前分类），刻意【不】watch slug 变化：
// 旧实例在页面过渡期仍存活，若 apiSlug 跟随 route 变化，useFetch 会立即用新 slug 重新请求、data 被清空
// → articles-grid(v-if contents>0) 与分页被移除 → 根容器(flex justify-center) 把孤立的标题(含 menu 图标)
// 瞬间居中到屏幕中央。重挂载下新实例 setup 自会用新 slug 初始化并请求，旧实例无需重请求；
// 同时 apiSlug 固定也从根源避免「导航到文章页时旧页用文章 slug 误请求 → 404」(原 watch+守卫方案的更彻底版本)。
const apiSlug = ref(slug.value);

// 使用全局站点设置
const { siteSettings } = useSiteSettings();
const siteName = computed(() => siteSettings.value?.siteName || siteConfig.site.name);
const photoCategorySlug = computed(() => siteSettings.value?.photoCategorySlug ?? "");
const contentPageSize = computed(() => siteSettings.value?.contentPageSize || CONTENT_PAGE_SIZE_DEFAULT);

// 从 URL query 参数中获取页码
const initialPage = route.query.page ? parseInt(route.query.page as string) : 1;
const page = ref(initialPage > 0 ? initialPage : 1);

// 获取分类文章数据
// URL/watch 基于 apiSlug（仅分类页内同步）：切分类时重新请求，SPA 导航离开文章页时不再误请求
// 顶层 await 维持异步 setup：普通模式等瓦片盖满、减少动效等旧页淡出后再挂载（见 useFadeOutOnNavigate）
await useFadeOutOnNavigate();
const { data, pending, error, refresh } = await useFetch(() => `/api/category/${apiSlug.value}/contents`, {
  headers: getInternalRequestHeaders(),
  query: { page, pageSize: contentPageSize },
  watch: [page, apiSlug],
});

const category = computed(() => data.value?.data?.category);
const contents = computed(() => data.value?.data?.contents || []);
const pagination = computed(() => data.value?.data?.pagination);

// 页码越界钳制：?page=999 等越界直链会把 page 归位到最后一页，避免渲染「第999/3页 + 暂无文章」矛盾空态。
// immediate：SSR payload 已把 pagination 解析为 page=999/totalPages=3，水合时不会再有「变化」，须立即求值才会钳制。
// 仅客户端：SSR 不触发 router.replace。
watch(
  pagination,
  pg => {
    if (!import.meta.client || !pg || pg.totalPages < 1) return;
    if (page.value > pg.totalPages) {
      page.value = pg.totalPages;
      router.replace({ path: `/category/${slug.value}`, query: { page: pg.totalPages.toString() } });
    }
  },
  { immediate: true },
);

// 判断是否为图片分类
const isPhotoCategory = computed(() => slug.value === photoCategorySlug.value);

// 将 contents 转换为瀑布流组件需要的格式（平铺所有封面）
const waterfallItems = computed(() => {
  const items: WaterfallItem[] = [];
  contents.value.forEach(content => {
    const contentSlug = content.slug;
    if (content.covers && content.covers.length > 0 && contentSlug) {
      content.covers.forEach(cover => {
        items.push({
          url: cover.url,
          title: content.title,
          desc: cover.desc,
          width: cover.width,
          height: cover.height,
          cid: content.cid,
          slug: contentSlug,
          categorySlug: slug.value,
        });
      });
    }
  });
  return items;
});

// 判断是否为404 —— 仅当真实 404 才当作「分类不存在」；瞬时 500/超时等走 isError 呈现重试态，避免把有效分类烘焙成 404
const isNotFound = computed(() => !pending.value && !category.value && (error.value?.statusCode === 404 || error.value?.status === 404));
// 非 404 的加载错误（瞬时 DB 抖动/网络/超时）：保留标题并给重试，不触发 setResponseStatus(404)
const isError = computed(() => !pending.value && !!error.value && !isNotFound.value);

// 分类不存在时让 SSR 返回 404（后端 API 已抛 404，但页面需显式设置状态码，否则 SSR 返 200 形成 soft-404）
if (import.meta.server) {
  const event = useRequestEvent();
  if (event && isNotFound.value) setResponseStatus(event, 404);
}

// 骨架屏显示状态
const showSkeleton = ref(false);
const isPaginating = ref(false);
const hasPlayedEntryFade = ref(false);
let skeletonTimer: ReturnType<typeof setTimeout> | null = null;
// 渐入/渐出相关 setTimeout 句柄集合：onBeforeUnmount 统一清空
const fadeTimers = new Set<ReturnType<typeof setTimeout>>();
let isUnmounted = false;
const trackFadeTimer = (id: ReturnType<typeof setTimeout>) => {
  fadeTimers.add(id);
  return id;
};

// 生成图片分类翻页骨架屏随机高度 - 模拟真实瀑布流的随机效果
const photoSkeletonHeights = ref<number[]>([]);
const skeletonHeights = [200, 240, 280, 220, 260, 230, 270, 250, 210, 290, 215, 265, 235, 275, 225, 285];
function refreshPhotoSkeletonHeights() {
  photoSkeletonHeights.value = Array.from({ length: skeletonCount.value }, () => 200 + Math.round(Math.random() * 110));
}
function getSkeletonHeight(index: number): number {
  return photoSkeletonHeights.value[index - 1] ?? skeletonHeights[(index - 1) % skeletonHeights.length] ?? 240;
}

// 骨架屏数量 - 根据分类类型动态调整
const skeletonCount = computed(() => {
  // 图片分类固定显示 16 个，数量保持原来的瀑布流加载密度
  if (isPhotoCategory.value) {
    return 16;
  }
  // 普通分类：如果已经有数据，使用当前文章数量；否则使用每页显示数量
  if (contents.value.length > 0) {
    return contents.value.length;
  }
  return contentPageSize.value || CONTENT_PAGE_SIZE_DEFAULT;
});

// 监听 pending，控制骨架屏显示
watch(pending, isLoading => {
  if (skeletonTimer) {
    clearTimeout(skeletonTimer);
    skeletonTimer = null;
  }

  if (isLoading) {
    // 首次进入图片分类不显示骨架屏；翻页/页码切换时才显示骨架屏。
    if (isPaginating.value) {
      if (isPhotoCategory.value) {
        refreshPhotoSkeletonHeights();
      }
      showSkeleton.value = true;
    } else if (!isPhotoCategory.value && category.value) {
      skeletonTimer = setTimeout(() => {
        showSkeleton.value = true;
      }, 1000);
    }
  } else {
    showSkeleton.value = false;
    isPaginating.value = false;
  }
});

// 翻页
function goToPage(newPage: number) {
  // 标记为翻页操作，立即显示骨架屏
  isPaginating.value = true;

  // 平滑滚回页面顶端
  window.scrollTo({ top: 0, behavior: "smooth" });

  // 直接更新页码，不进行渐出动画
  router.push({
    path: `/category/${slug.value}`,
    query: { page: newPage.toString() },
  });
  page.value = newPage;
}

// 将所有渐入元素置为隐藏初始态：
// 普通元素 opacity-0 + translate-y-8；照片瀑布流（.photo-stream-fade）仅 opacity-0，
// 不对其高子树施加 transform，避免逐帧重绘
// 减少动效偏好下不隐藏：内容直接可见，避免「先消失再出现」的闪烁
const hideFadeElements = (includeEntryFade = false) => {
  if (prefersReducedMotion()) return;
  // 转场期间不摆隐藏初态：随后 triggerFadeIn 会直接落终态（视口内元素无渐入直接出现）
  if (isPageTransitionActive()) return;
  const selector = includeEntryFade ? ".fade-in-element, .entry-fade-element" : ".fade-in-element";

  document.querySelectorAll<HTMLElement>(selector).forEach(el => {
    const photoStream = el.classList.contains("photo-stream-fade");
    const shifted = el.classList.contains("translate-y-8");
    const rect = el.getBoundingClientRect();
    const offset = shifted ? 32 : 0;
    const docTop = rect.top + window.scrollY - offset;
    const docBottom = rect.bottom + window.scrollY - offset;
    // 首屏可见元素只淡入；照片瀑布流不加位移
    const keepStill = photoStream || (docTop < window.innerHeight && docBottom > 0);

    // 无过渡地摆到初态，避免隐藏瞬间的可见跳动
    el.style.transition = "none";
    el.classList.remove("opacity-100", "translate-y-0", "translate-y-8");
    if (!keepStill) el.classList.add("translate-y-8");
    void el.offsetHeight;
    el.style.transition = "";
    el.classList.add("opacity-0");
  });
};

// 触发渐入动画
function triggerFadeIn(includeEntryFade = false) {
  nextTick(() => {
    requestAnimationFrame(() => {
      const selector = includeEntryFade ? ".fade-in-element, .entry-fade-element" : ".fade-in-element";
      const elements = document.querySelectorAll<HTMLElement>(selector);

      // 像素转场期间：内容直接出现，不播渐入过渡
      if (isPageTransitionActive()) {
        instantRevealElements(elements, el => {
          el.classList.remove("opacity-0", "translate-y-8");
          el.classList.add("opacity-100", "translate-y-0");
        });
        return;
      }

      elements.forEach(el => {
        const shifted = el.classList.contains("translate-y-8");
        el.classList.remove("opacity-0", "translate-y-8");
        el.classList.add("opacity-100");
        // 仅原处于位移初态的元素补 translate-y-0 触发上移；首屏元素只淡入
        if (shifted) el.classList.add("translate-y-0");
      });
    });
  });
}

const triggerEntryFadeIn = () => {
  if (hasPlayedEntryFade.value) return;

  hasPlayedEntryFade.value = true;
  hideFadeElements(true);
  triggerFadeIn(true);
};

// 监听数据加载状态，触发渐入渐出动画
watch(pending, (newVal, oldVal) => {
  // 数据加载完成，触发渐入动画
  if (oldVal && !newVal) {
    // 设置页面标题供导航栏使用
    if (category.value?.name) {
      const { setPageTitle } = usePageTitle();
      setPageTitle(category.value.name, "ri:menu-line");
    }

    // 强制触发渐入动画
    trackFadeTimer(
      setTimeout(() => {
        if (isUnmounted) return;
        const includeEntryFade = !hasPlayedEntryFade.value;

        // 对于图片分类，需要先重置状态再触发动画
        if (isPhotoCategory.value) {
          hideFadeElements(includeEntryFade);
          // 需要下一帧再触发动画，否则浏览器会合并DOM更新导致动画不播放
          requestAnimationFrame(() => {
            triggerFadeIn(includeEntryFade);
            hasPlayedEntryFade.value = true;
          });
        } else {
          triggerFadeIn(includeEntryFade);
          hasPlayedEntryFade.value = true;
        }
      }, 50),
    );
  }

  // 开始加载新数据时，确保所有元素隐藏（只改变透明度）
  if (!oldVal && newVal && category.value) {
    hideFadeElements();
  }
});

// 监听路由变化，确保 URL 参数变化时也能正确更新
watch(
  () => route.query.page,
  newPage => {
    // 确保用户仍然在分类页面
    if (!route.path.startsWith(`/category/${slug.value}`)) {
      return;
    }

    const pageNum = newPage ? parseInt(newPage as string) : 1;
    if (pageNum > 0 && pageNum !== page.value) {
      isPaginating.value = true;
      page.value = pageNum;

      // 重置所有元素状态（只改变透明度）
      hideFadeElements();

      // 等待数据加载完成后触发动画
      trackFadeTimer(
        setTimeout(() => {
          if (isUnmounted) return;
          triggerFadeIn();
        }, 300),
      );
    }
  },
);

// 切换到不同分类由「重挂载 + 新实例 onMounted→triggerEntryFadeIn」处理；
// 这里不再 watch route.params.slug：旧实例响应它会把 page 重置为 1 触发 useFetch 重请求，
// data 被清空致 articles-grid 被移除，根容器(flex justify-center) 把孤立标题(menu 图标)居中到屏幕中央。

// 监听分类数据变化，设置标题
watch(
  category,
  newCategory => {
    if (newCategory?.name) {
      const { setPageTitle } = usePageTitle();
      setPageTitle(newCategory.name, "ri:menu-line");
    }
  },
  { immediate: true },
);

// 页面标题
usePageSeo({
  title: computed(() => {
    if (pending.value) return `加载中... - ${siteName.value}`;
    if (isError.value) return `加载失败 - ${siteName.value}`;
    if (isNotFound.value) return `分类不存在 - ${siteName.value}`;
    return `分类 ${category.value?.name} - ${siteName.value}`;
  }),
  description: computed(() =>
    category.value ? siteConfig.seo.pages.category.description(category.value.name, category.value.desc ?? "") : "",
  ),
  keywords: computed(() => (category.value ? siteConfig.seo.pages.category.keywords(category.value.name, category.value.desc ?? "") : "")),
});

// 初始化渐入动画
onMounted(() => {
  // 延迟触发，确保 DOM 完全渲染
  trackFadeTimer(
    setTimeout(() => {
      if (isUnmounted) return;
      triggerEntryFadeIn();
    }, 100),
  );
});

onBeforeUnmount(() => {
  isUnmounted = true;
  if (skeletonTimer) {
    clearTimeout(skeletonTimer);
    skeletonTimer = null;
  }
  for (const id of fadeTimers) clearTimeout(id);
  fadeTimers.clear();
});

// RSS alternate:分类 RSS,前端订阅器/读者在分类页能一键订阅
useHead({
  link: [
    {
      rel: "alternate",
      type: RSS_LINK_TYPE,
      title: `${category.value?.name ?? "分类"} 订阅`,
      href: computed(() => `/feed/category/${apiSlug.value}`),
    },
  ],
});
</script>

<template>
  <ClientOnly>
    <div
      :class="[
        'mx-auto',
        isPhotoCategory ? 'photo-category-shell max-w-[1800px] -mt-6' : 'max-w-225 flex flex-col justify-center items-center',
      ]"
    >
      <!-- 404（加载由全局页面过渡兜底，pending 期间普通分类显示骨架屏） -->
      <NotFound v-if="isNotFound" title="分类不存在" />

      <!-- 非 404 加载错误：保留标题并给重试，避免瞬时故障被渲染成 NotFound/被 SSR 写成 404 -->
      <div v-else-if="isError" class="text-center py-24 fade-in-element opacity-0 translate-y-8 duration-600 ease-out">
        <Icon name="lucide:alert-circle" aria-hidden="true" class="size-12 text-destructive mx-auto mb-4" />
        <h2 class="text-xl font-bold mb-2">加载失败</h2>
        <p class="text-muted-foreground mb-4">请稍后重试</p>
        <button
          type="button"
          data-glow="solid-pill"
          class="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 cursor-pointer"
          @click="refresh()"
        >
          <Icon name="lucide:refresh-cw" class="size-4" />
          重试
        </button>
      </div>

      <!-- 图片分类 - 瀑布流布局 -->
      <template v-else-if="isPhotoCategory">
        <nav
          v-if="pagination && pagination.totalPages > 1"
          aria-label="图片分页"
          data-glow="pill"
          class="photo-page-control entry-fade-element sticky top-[calc(100vh-3.4rem)] bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 inline-grid grid-cols-[1.45rem_auto_1.45rem] items-center gap-0.5 w-max my-0 mb-2 p-[0.22rem] border border-slate-200/90 rounded-full bg-white/82 shadow-lg shadow-slate-900/8 backdrop-blur-xl max-md:top-[calc(100vh-3rem)] max-md:bottom-4 max-md:left-4 max-md:ml-3 opacity-0 translate-y-8 duration-600 ease-out"
        >
          <button
            type="button"
            :disabled="pagination.page <= 1 || pending"
            class="inline-flex items-center justify-center w-6 h-6 cursor-pointer rounded-full text-slate-500 bg-transparent hover:bg-gray-200 hover:text-slate-500 disabled:text-slate-300 disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-2 transition-colors duration-300"
            @click="goToPage(pagination.page - 1)"
          >
            <Icon name="ri-arrow-left-double-line" />
          </button>
          <span class="photo-page-current inline-flex items-baseline justify-center min-w-10 px-1 leading-1 whitespace-nowrap">
            <strong class="text-slate-900 text-[0.92rem] font-extrabold tracking-tighter">{{ pagination.page }}</strong>
            <em class="text-slate-400 text-[0.62rem] font-bold not-italic ml-1">/{{ pagination.totalPages }}</em>
          </span>
          <button
            type="button"
            :disabled="pagination.page >= pagination.totalPages || pending"
            class="inline-flex items-center justify-center w-6 h-6 cursor-pointer rounded-full text-slate-500 bg-transparent hover:bg-gray-200 hover:text-slate-500 disabled:text-slate-300 disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-2 transition-colors duration-300"
            @click="goToPage(pagination.page + 1)"
          >
            <Icon name="ri-arrow-right-double-line" />
          </button>
        </nav>

        <!-- 图片分类翻页骨架屏：首次进入不显示，仅页码切换/翻页加载时显示 -->
        <div v-if="showSkeleton" class="w-full columns-1 min-[465px]:columns-2 md:columns-3 lg:columns-4 gap-1.5">
          <div
            v-for="i in skeletonCount"
            :key="`skeleton-${i}`"
            class="block mb-2.5 overflow-hidden relative rounded-lg bg-white/95 dark:bg-gray-900/95 backdrop-blur-md shadow-sm"
            :style="{
              minHeight: getSkeletonHeight(i) + 'px',
            }"
          >
            <div
              class="w-full h-full bg-linear-to-br from-slate-100 to-slate-200 dark:from-slate-700/30 dark:to-slate-600/30 animate-pulse"
              :style="{ minHeight: getSkeletonHeight(i) + 'px' }"
            />
          </div>
        </div>

        <!-- 图片列表：照片分类首次进入直接渲染图片流，依赖图片宽高占位，避免整页骨架屏卡顿 -->
        <div
          v-else-if="contents.length > 0"
          class="fade-in-element duration-600 ease-out opacity-0"
          :class="isPhotoCategory ? 'photo-stream-fade' : 'translate-y-8'"
        >
          <WaterfallGrid :items="waterfallItems" />
        </div>

        <!-- 空状态 -->
        <div v-else class="text-center py-20 text-slate-500 fade-in-element opacity-0 translate-y-8 duration-600 ease-out">暂无文章</div>
      </template>

      <!-- 普通分类 - 网格布局 -->
      <template v-else>
        <!-- 标题 -->
        <header class="my-12 entry-fade-element opacity-0 translate-y-8 duration-600 ease-out">
          <h1 class="text-[3em] font-extrabold text-slate-900 dark:text-slate-100 flex items-center">
            <Icon name="ri:menu-line" class="inline-block size-12 mr-2" />{{ category?.name }}
          </h1>
          <p v-if="category?.desc" class="text-slate-600 dark:text-slate-400 mt-2">{{ category.desc }}</p>
        </header>

        <!-- 文章列表 -->
        <div
          v-if="contents.length > 0 && !showSkeleton"
          class="articles-grid grid grid-cols-1 md:grid-cols-2 w-full gap-5 fade-in-element opacity-0 translate-y-8 duration-600 ease-out"
        >
          <ArticleCard
            v-for="content in contents"
            :key="content.cid"
            :content="content"
            :link-slug="apiSlug"
            :likes-count="content.like_num"
            meta-mode="tags"
          />
        </div>

        <!-- 骨架屏：只留一个大的卡片轮廓 -->
        <div v-else-if="showSkeleton" class="grid grid-cols-1 md:grid-cols-2 w-full gap-5">
          <div
            v-for="i in skeletonCount"
            :key="`skeleton-${i}`"
            class="relative flex flex-col h-70 max-md:h-65 overflow-hidden rounded-[15px] bg-slate-100 dark:bg-gray-800 animate-pulse shadow-sm"
          >
            <!-- 封面骨架（占满整卡） -->
            <div class="absolute inset-0 bg-linear-to-br from-slate-100 to-slate-200 dark:from-slate-700/30 dark:to-slate-600/30" />
          </div>
        </div>

        <!-- 空状态 -->
        <div
          v-else-if="contents.length === 0 && !pending"
          class="text-center py-20 text-slate-500 fade-in-element opacity-0 translate-y-8 duration-600 ease-out"
        >
          暂无文章
        </div>
      </template>

      <!-- 分页 -->
      <PaginationNav
        v-if="!isPhotoCategory"
        class="entry-fade-element mt-10 opacity-0 translate-y-8 duration-600 ease-out"
        aria-label="分类分页"
        :page="pagination?.page ?? 1"
        :total-pages="pagination?.totalPages ?? 0"
        @change="goToPage"
      />
    </div>
  </ClientOnly>
</template>

<style scoped>
/* 渐入动画 - JS 通过 .fade-in-element/.entry-fade-element 选择器操作，必须保留 */
.fade-in-element,
.entry-fade-element {
  transition:
    opacity 0.6s cubic-bezier(0.4, 0, 0.2, 1),
    transform 0.6s cubic-bezier(0.4, 0, 0.2, 1);
}

/* 照片分类瀑布流淡入：仅透明度，提升到合成层让动画走 compositor 而非主线程逐帧重绘高子树 */
.photo-stream-fade {
  will-change: opacity;
}

.translate-y-0 {
  transform: translateY(0);
}

.translate-y-8 {
  transform: translateY(2rem);
}

.duration-600 {
  transition-duration: 0.6s;
}

.ease-out {
  transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
}
</style>
