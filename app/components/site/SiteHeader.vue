<script setup lang="ts">
import { siteConfig } from "~~/site.config";
import type { BreadcrumbItem } from "~/types/components/header";

const route = useRoute();

// 使用全局站点设置
const { siteSettings, siteUrl } = useSiteSettings();
const siteName = computed(() => siteSettings.value?.siteName || siteConfig.site.name);
// 首页胶囊标题里的域名 host（如 imqi1.com），取后台设置的站点地址，未配置时回落 site.config.ts
const siteHost = computed(() => {
  try {
    return new URL(siteUrl.value).host;
  } catch {
    return siteConfig.site.rootDomain;
  }
});

// 获取页面标题（从页面组件设置）
const { getPageTitle, getPageIcon, getPageCategory } = usePageTitle();
const pageTitle = computed(() => getPageTitle().value || null);
const pageIcon = computed(() => getPageIcon().value || null);
const pageCategory = computed(() => getPageCategory().value || null);

const breadcrumbs = computed<BreadcrumbItem[]>(() => {
  const path = route.path;
  const items: BreadcrumbItem[] = [];

  // 首页
  if (path === "/") {
    items.push({
      name: siteName.value,
      icon: "ri:home-line",
      isCurrent: true,
    });
    return items;
  }

  // 添加首页
  items.push({
    name: "",
    icon: "ri:home-line",
    href: "/",
  });

  // 文章页
  if (path.startsWith("/content/")) {
    // 添加分类（如果有）
    if (pageCategory.value) {
      items.push({
        name: pageCategory.value.name,
        icon: "ri:menu-line",
        href: `/category/${pageCategory.value.slug}`,
      });
    }

    // 添加文章标题
    items.push({
      name: pageTitle.value || "文章",
      icon: pageIcon.value || "ri:file-edit-line",
      isCurrent: true,
    });
  }
  // 独立页面
  else if (path.startsWith("/pages/")) {
    items.push({
      name: (route.meta.title as string) || "页面",
      icon: "ri:file-3-line",
      isCurrent: true,
    });
  }
  // 分类页
  else if (path.startsWith("/category/")) {
    items.push({
      name: pageTitle.value || "分类",
      icon: pageIcon.value || "ri:menu-line",
      isCurrent: true,
    });
  }
  // 标签页
  else if (path.startsWith("/tag/")) {
    items.push({
      name: pageTitle.value || "标签",
      icon: pageIcon.value || "ri:hashtag",
      isCurrent: true,
    });
  }
  // 搜索页
  else if (path.startsWith("/search")) {
    items.push({
      name: "搜索",
      icon: "ri:search-line",
      isCurrent: true,
    });
  }
  // 留言页
  else if (path === "/messages") {
    items.push({
      name: "留言",
      icon: "ri:chat-1-line",
      isCurrent: true,
    });
  }
  // 友链页
  else if (path === "/links") {
    items.push({
      name: "友链",
      icon: "ri:links-line",
      isCurrent: true,
    });
  }
  // 关于页
  else if (path === "/about") {
    items.push({
      name: "关于",
      icon: "ri:user-line",
      isCurrent: true,
    });
  }
  // 协议页
  else if (path === "/agreement") {
    items.push({
      name: "协议",
      icon: "ri:file-text-line",
      isCurrent: true,
    });
  }
  // 站点地图页
  else if (path === "/sitemap") {
    items.push({
      name: "站点地图",
      icon: "ri:map-pin-line",
      isCurrent: true,
    });
  }
  // 更新日志页
  else if (path === "/changelogs") {
    items.push({
      name: "更新日志",
      icon: "ri:git-commit-line",
      isCurrent: true,
    });
  }
  // 文章归档页
  else if (path === "/archiving") {
    items.push({
      name: "文章归档",
      icon: "ri:archive-line",
      isCurrent: true,
    });
  }
  // 我的订阅页
  else if (path === "/subscribes") {
    items.push({
      name: "我的订阅",
      icon: "ri-rss-line",
      isCurrent: true,
    });
  }
  // 地图中心页（我的足迹 / 访客分布）
  else if (path === "/map") {
    items.push({
      name: "地图",
      icon: "ri:map-2-line",
      isCurrent: true,
    });
  }
  // 404或其他
  else {
    items.push({
      name: "页面未找到",
      icon: "ri:close-large-fill",
      isCurrent: true,
    });
  }

  return items;
});

// 地图中心页：面包屑透明浮于全屏地图之上（原 /travel 已并入 /map）
const isTravelPage = computed(() => route.path === "/map");
// zhheo 式毛玻璃：渐变(上浅下深)直接作背景 + blur(20px) + 柔和阴影。
// 不用 ::before：那是 zhheo 为滚动淡入才加的，常驻态下会把正文画到渐变层下面。
const travelNavPillClass =
  "text-slate-900 dark:text-slate-100 bg-linear-to-b from-white/60 to-white/85 dark:from-black/60 dark:to-black/85 backdrop-blur-[20px] shadow-[0_8px_16px_-4px_rgba(44,45,48,0.047)]";
const navPillClass = computed(() => (isTravelPage.value ? travelNavPillClass : "backdrop-blur-xl bg-white/75 dark:bg-gray-900/75"));
const navPillTransparentClass = computed(() =>
  isTravelPage.value ? travelNavPillClass : "backdrop-blur-xl bg-white/0 dark:bg-gray-900/0 shadow-[0_5px_20px_-5px_hsla(0,16%,87%,0)]",
);

// 获取当前页标题（用于向下滚动时显示）
const currentPageTitle = computed(() => {
  const lastItem = breadcrumbs.value[breadcrumbs.value.length - 1];
  const pageName = lastItem?.name || "";

  // 如果是主页，显示"站点名称 - 当前域名host"
  if (route.path === "/") {
    return `${siteName.value} - ${siteHost.value}`;
  }

  // 其他页面显示"页名称 - 站点名称"
  return pageName ? `${pageName} - ${siteName.value}` : siteName.value;
});

// 滚动监听
const isScrolled = ref(false);
// 滚动方向：true=向下，false=向上（默认为true，让页面加载时显示标题）
const isScrollingDown = ref(true);
// 上次滚动位置
let lastScrollY = 0;

// 监听路由变化，重置滚动方向状态
const isRouteChanging = ref(false);
const isInitialLoad = ref(false);
let shouldIgnoreScroll = false;

watch(
  () => route.path,
  () => {
    // 标记路由正在切换和初始加载，忽略滚动事件
    isRouteChanging.value = true;
    isInitialLoad.value = true;
    shouldIgnoreScroll = true;

    // 重置状态
    isScrollingDown.value = true;
    lastScrollY = 0;
    isScrolled.value = false;

    // 延迟恢复状态，确保没有动画
    setTimeout(() => {
      isRouteChanging.value = false;
    }, 50);

    // 初始加载状态持续更长时间，然后恢复滚动监听
    setTimeout(() => {
      isInitialLoad.value = false;
      shouldIgnoreScroll = false;
    }, 500);
  },
);

// 滚动监听（合流到全局单一 rAF tick，见 useScrollRaf）
useScrollRaf(scrollY => {
  // 如果正在路由切换，忽略滚动事件
  if (shouldIgnoreScroll) return;

  // 检测滚动方向
  if (scrollY > lastScrollY) {
    isScrollingDown.value = true;
  } else if (scrollY < lastScrollY) {
    isScrollingDown.value = false;
  }

  lastScrollY = scrollY;
  isScrolled.value = scrollY > 20;
});
</script>

<template>
  <nav
    class="sticky top-5 z-50 h-0 transition-all duration-300 max-md:top-4 max-md:right-2"
    :class="{ sticked: isScrolled }"
    aria-label="主导航"
  >
    <div class="flex justify-between items-center max-w-225 mx-auto relative pointer-events-none *:pointer-events-auto">
      <!-- 左侧Logo - PC端显示 -->
      <NuxtLink
        to="/"
        data-glow="solid-pill"
        class="hidden md:flex items-center gap-1 px-4 py-2 rounded-full relative overflow-hidden transition-all duration-300 group font-serif font-[450]"
        :class="
          isTravelPage
            ? travelNavPillClass
            : [
                'backdrop-blur-xl bg-white/0 dark:bg-gray-900/0 shadow-[0_5px_20px_-5px_hsla(0,16%,87%,0)]',
                isScrolled ? 'bg-white/75 dark:bg-gray-900/75 shadow-xs' : '',
              ]
        "
      >
        <img :src="publicAsset(siteConfig.seo.ogImage)" alt="" class="w-5.5 h-5.5" />
        <span class="text-[0.95em] font-black -top-px relative">{{ siteName }}</span>
        <div
          aria-hidden="true"
          class="absolute inset-0 items-center group-hover:opacity-100 opacity-0 transition-all duration-300 justify-center flex bg-blue-600"
        >
          <Icon name="ri:home-fill" class="size-5 text-white" mode="svg" />
        </div>
      </NuxtLink>

      <!-- 中间面包屑胶囊 - PC端显示 -->
      <div class="absolute left-1/2 top-0.5 -translate-x-1/2 -translate-y-1/2 hidden md:flex font-serif font-[450]">
        <ClientOnly>
          <!-- 首页：固定显示标题 -->
          <div
            v-if="route.path === '/'"
            data-glow="blue-pill"
            class="absolute left-1/2 -translate-x-1/2 top-0 flex items-center justify-center gap-2 px-4 py-2 rounded-full transition-all duration-300 w-max"
            :class="[navPillClass, isScrolled && !isTravelPage ? 'shadow-xs' : '']"
          >
            <div class="flex items-center gap-1 font-medium text-sm">
              <span>{{ currentPageTitle }}</span>
            </div>
          </div>

          <!-- 其他页面：滚动切换 -->
          <template v-else>
            <!-- 路由切换时或初始加载时：直接显示标题，无动画 -->
            <div
              v-if="isRouteChanging || isInitialLoad"
              data-glow="blue-pill"
              class="absolute left-1/2 -translate-x-1/2 top-0 flex items-center justify-center gap-2 px-4 py-2 rounded-full transition-all duration-300 w-max"
              :class="navPillClass"
            >
              <div class="flex items-center gap-1 font-medium text-sm">
                <span>{{ currentPageTitle }}</span>
              </div>
            </div>

            <!-- 正常滚动时：有过渡动画 -->
            <Transition v-else :name="isScrollingDown ? 'breadcrumb-slide-up' : 'breadcrumb-slide-down'">
              <!-- 向下滚动时：显示当前页标题 -->
              <div
                v-if="isScrollingDown"
                key="title"
                data-glow="blue-pill"
                class="absolute left-1/2 -translate-x-1/2 top-0 flex items-center justify-center gap-2 px-4 py-2 rounded-full transition-all duration-300 w-max"
                :class="[navPillClass, isScrolled && !isTravelPage ? 'shadow-xs' : '']"
              >
                <div class="flex items-center gap-1 font-medium text-sm">
                  <span>{{ currentPageTitle }}</span>
                </div>
              </div>

              <!-- 向上滚动时：显示完整面包屑 -->
              <div
                v-else
                key="breadcrumbs"
                data-glow="blue-pill"
                class="absolute left-1/2 -translate-x-1/2 top-0 flex items-center justify-center gap-2 px-4 py-2 rounded-full transition-all duration-300 w-max"
                :class="[navPillTransparentClass, isScrolled && !isTravelPage ? 'bg-white/75 dark:bg-gray-900/75 shadow-xs' : '']"
              >
                <nav class="flex items-center gap-2 text-sm" aria-label="面包屑">
                  <ol class="flex items-center gap-2">
                    <template v-for="(item, index) in breadcrumbs" :key="index">
                      <template v-if="index > 0">
                        <li aria-hidden="true" class="text-muted-foreground">/</li>
                      </template>
                      <li>
                        <NuxtLink
                          v-if="item.href && !item.isCurrent"
                          :to="item.href"
                          class="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors no-underline"
                        >
                          <Icon v-if="item.icon" :name="item.icon" aria-hidden="true" class="size-4" />
                          <span v-if="item.name" class="hidden sm:inline">{{ item.name }}</span>
                        </NuxtLink>
                        <span v-else aria-current="page" class="flex items-center gap-1 font-medium">
                          <Icon v-if="item.icon" :name="item.icon" aria-hidden="true" class="size-4" />
                          <span>{{ item.name }}</span>
                        </span>
                      </li>
                    </template>
                  </ol>
                </nav>
              </div>
            </Transition>
          </template>
        </ClientOnly>
      </div>

      <!-- 右侧导航菜单 -->
      <SiteNavMenu :site-name="siteName" />
    </div>
  </nav>
</template>

<style scoped>
.no-underline {
  text-decoration: none;
}

/* 向上滚动动画：面包屑显示 */
.breadcrumb-slide-down-enter-active,
.breadcrumb-slide-down-leave-active {
  transition:
    opacity 0.2s ease-in-out,
    transform 0.2s ease-in-out;
}

.breadcrumb-slide-down-enter-from {
  opacity: 0;
  transform: translateY(4px);
}

.breadcrumb-slide-down-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

/* 向下滚动动画：标题显示 */
.breadcrumb-slide-up-enter-active,
.breadcrumb-slide-up-leave-active {
  transition:
    opacity 0.2s ease-in-out,
    transform 0.2s ease-in-out;
}

.breadcrumb-slide-up-enter-from {
  opacity: 0;
  transform: translateY(-4px);
}

.breadcrumb-slide-up-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
