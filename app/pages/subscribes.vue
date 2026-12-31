<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import { useScrollFadeMask } from "~/composables/useScrollFadeMask";
import type { SubscribePost, SubscribeSource } from "~/types/apis/subscribes";
import { siteConfig } from "~~/site.config";

// 使用全局站点设置
const { siteSettings } = useSiteSettings();
const siteName = computed(() => siteSettings.value?.siteName || siteConfig.site.name);
const feedCacheInterval = computed(() => siteSettings.value?.feedCacheInterval || 8);

// 使用全局认证状态
const { isLoggedIn, isLoadingAuth } = useAuth();

usePageSeo({
  title: computed(() => `我的订阅 - ${siteName.value}`),
  description: siteConfig.seo.pages.subscribes.description,
  keywords: siteConfig.seo.pages.subscribes.keywords,
});

// 顶层 await useFetch：数据在挂载前（旧页面渐出期间）就绪，配合 Suspense 让旧页面完整渐出，渐入时直接带数据。
// 订阅源列表含随机洗牌，故用 ref 并在 onMounted（仅客户端）计算，避免 SSR/客户端各洗一次导致 hydration 不一致。
// 服务端渲染时通过内部请求 header 放行 referer-check（与其它页面一致）。
// 顶层 await 维持异步 setup：切页时机（瓦片盖满 / 旧页淡出完成）由路由守卫控制
await useFadeOutOnNavigate();
const {
  data: contentsRes,
  pending,
  error: fetchError,
  refresh,
} = await useFetch("/api/subscribes", {
  headers: getInternalRequestHeaders(),
});
const contents = computed(() => contentsRes.value?.data || []);
const error = computed<string | null>(() => (fetchError.value ? fetchError.value.message || "获取订阅文章失败" : null));
const isLoaded = computed(() => !pending.value);

// 获取当前选择的订阅源ID
const route = useRoute();
const selectedSourceId = computed(() => {
  const sourceId = route.query.source;
  if (!sourceId) return null;
  // 非法 query（如 ?source=abc）parseInt 得 NaN，会把列表全过滤空又让"全部"高亮，状态自相矛盾；回退为 null
  const parsed = parseInt(sourceId as string);
  return Number.isNaN(parsed) ? null : parsed;
});

// 用于强制重新渲染动画的key
const animationKey = ref(0);

// 相对时间（formatDate）依赖 now，SSR 与客户端各算一次会文本 mismatch；水合前先给绝对日期，水合后再切相对时间
const isHydrated = ref(false);

// 左侧边栏引用
const sidebarRef = ref<HTMLElement | null>(null);

// 侧栏滚动时的上下羽化边缘（仅高度不足需滚动时才出现）
const { atStart, atEnd } = useScrollFadeMask(sidebarRef);

// 折叠菜单状态
const isExpanded = ref(false);

// 处理左侧边栏的滚轮事件
function handleSidebarWheel(event: WheelEvent) {
  const sidebar = sidebarRef.value;
  if (sidebar && event.target instanceof Node && sidebar.contains(event.target)) {
    const delta = event.deltaY;
    // 仅当侧栏真正可滚动、且当前方向还能再滚时才拦截；否则放行让页面滚动（否则悬停左侧窄条会吞掉整页滚轮）
    const canScroll =
      sidebar.scrollHeight > sidebar.clientHeight + 1 &&
      !((delta > 0 && sidebar.scrollTop + sidebar.clientHeight >= sidebar.scrollHeight - 1) || (delta < 0 && sidebar.scrollTop <= 1));
    if (!canScroll) return;

    event.preventDefault();
    event.stopPropagation();
    sidebar.scrollTop += delta;
  }
}

// 切换折叠状态
function toggleExpanded(event?: MouseEvent) {
  (event?.currentTarget as HTMLElement | null)?.blur();
  isExpanded.value = !isExpanded.value;
}

// 显示的订阅源列表（折叠时最多4个，展开时显示全部）
const displayedSubscribes = computed(() => {
  if (isExpanded.value) {
    return subscribes.value;
  }
  return subscribes.value.slice(0, 4);
});

// 剩余订阅源数量
const remainingCount = computed(() => Math.max(0, subscribes.value.length - 4));

const expandTooltip = computed(() => ({
  content: `还有 ${remainingCount.value} 个订阅源`,
  triggers: ["hover"],
}));

const collapseTooltip = {
  content: "收起",
  triggers: ["hover"],
};

onMounted(() => {
  // 计算订阅源列表（含随机洗牌，仅客户端）
  computeSubscribes();

  isHydrated.value = true;

  // 添加滚轮事件监听
  if (import.meta.client) {
    window.addEventListener("wheel", handleSidebarWheel, { passive: false });
  }
});

onUnmounted(() => {
  if (import.meta.client) {
    window.removeEventListener("wheel", handleSidebarWheel);
  }
});

// 订阅源列表（含随机洗牌）。用 ref 而非 computed，并在 onMounted（仅客户端）计算，
// 避免 SSR 与客户端各自随机一次导致 hydration 不一致。
const subscribes = ref<SubscribeSource[]>([]);

function computeSubscribes() {
  const subscribeMap = new Map();
  contents.value.forEach(content => {
    if (!subscribeMap.has(content.subscribeId)) {
      subscribeMap.set(content.subscribeId, {
        id: content.subscribeId,
        name: content.subscribeName,
        avatar: content.subscribeAvatar,
        contentCount: 0,
      });
    }
    subscribeMap.get(content.subscribeId).contentCount++;
  });
  const arr = Array.from(subscribeMap.values());
  // 随机排序（Fisher-Yates 洗牌算法）
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  subscribes.value = arr;
}

// 筛选后的文章列表
const filteredContents = computed(() => {
  if (!selectedSourceId.value) return contents.value;
  return contents.value.filter(content => content.subscribeId === selectedSourceId.value);
});

// 重新加载订阅文章（错误重试用）
async function reload() {
  await refresh();
  computeSubscribes();
}

// 封面加载失败：先换 no-referrer 重试一次（不少图床只拦外站 referer，不拦空 referer），仍失败则显示标题首字 + 失败原因
const coverRetryIds = ref(new Set<number>());
const coverErrors = ref(new Map<number, string>());

// img 的 error 事件不带原因，只能从 URL（http 会被 CSP img-src 拦截）和资源计时里的 HTTP 状态推断
function describeCoverError(src: string): string {
  if (src.startsWith("http:")) return "HTTP 图片被策略拦截";
  const entry = performance.getEntriesByName(src).at(-1) as PerformanceResourceTiming | undefined;
  const status = entry?.responseStatus;
  if (!status) return "被拦截或网络不可达";
  if (status === 403) return "403 防盗链";
  if (status >= 400) return String(status);
  return "内容不是图片";
}

function onCoverError(content: SubscribePost) {
  if (!content.cover) return;
  if (!coverRetryIds.value.has(content.id)) {
    coverRetryIds.value.add(content.id);
    return;
  }
  coverErrors.value.set(content.id, describeCoverError(content.cover));
}

function coverErrorOf(content: SubscribePost): string | undefined {
  return coverErrors.value.get(content.id);
}

// SSR 渲染的 <img> 若在水合前就加载失败，error 事件没人接；挂载后补查一次已失败的封面
onMounted(() => {
  document.querySelectorAll<HTMLImageElement>("img[data-subscribe-cover]").forEach(img => {
    if (!img.complete || img.naturalWidth > 0) return;
    const content = contents.value.find(item => item.id === Number(img.dataset.subscribeCover));
    if (content) onCoverError(content);
  });
});

function formatDate(dateStr: string | Date | null) {
  if (!dateStr) return "";
  const date = new Date(dateStr);
  // 水合前（含 SSR）不能算相对时间：now 在两端不同会导致文本 mismatch。用 UTC 绝对日期，两端一致。
  if (!isHydrated.value) {
    return formatAbsoluteDate(date);
  }
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const weeks = Math.floor(days / 7);
  const months = Math.floor(days / 30);
  const years = Math.floor(days / 365);

  if (days === 0) {
    const hours = Math.floor(diff / (1000 * 60 * 60));
    if (hours === 0) {
      const minutes = Math.floor(diff / (1000 * 60));
      return minutes === 0 ? "刚刚" : `${minutes}分钟前`;
    }
    return `${hours}小时前`;
  } else if (days === 1) {
    return "昨天";
  } else if (years > 0) {
    return `${years}年前`;
  } else if (months > 0) {
    return `${months}个月前`;
  } else if (weeks > 0) {
    return `${weeks}周前`;
  } else {
    return `${days}天前`;
  }
}

function truncateDescription(desc: string | null, maxLength = 150) {
  if (!desc) return "";
  return desc.length > maxLength ? desc.substring(0, maxLength) + "..." : desc;
}

// 选择订阅源
function selectSubscribe(sourceId: number | null) {
  if (sourceId === selectedSourceId.value) return;

  const query = { ...route.query };
  if (sourceId) {
    query.source = sourceId.toString();
  } else {
    delete query.source;
  }

  // 更新动画key以触发重新渲染
  animationKey.value++;

  navigateTo({ query });
}

// 清除筛选
function clearFilter() {
  selectSubscribe(null);
}
</script>

<template>
  <div class="container mx-auto max-w-6xl">
    <!-- 页面头部 -->
    <header v-scroll-reveal class="mb-8">
      <h1 class="text-[3em] font-extrabold mb-2.5">订阅文章</h1>
      <p class="text-[0.8em] text-slate-600 dark:text-slate-400">来自各大订阅源的最新文章，每{{ feedCacheInterval }}小时自动更新</p>
      <ClientOnly>
        <a
          v-if="isLoggedIn && !isLoadingAuth"
          href="/admin/subscribes"
          target="_blank"
          class="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline mt-1"
        >
          <Icon name="lucide:edit" class="size-3" />
          管理订阅
        </a>
      </ClientOnly>
      <MapEntryLinks :views="['blogs']" title="看一看这些站点位于哪里" class="mt-3" />
    </header>

    <!-- 加载占位：客户端重新拉取（如错误重试）时避免空白 -->
    <div v-if="!isLoaded" class="flex items-center justify-center py-20">
      <PixelSpinner :cell="7" />
      <p class="ml-3 text-muted-foreground">加载中...</p>
    </div>

    <!-- 错误状态 -->
    <div v-if="isLoaded && error" v-scroll-reveal class="text-center py-16">
      <Icon name="lucide:alert-circle" class="size-16 text-destructive/50 mx-auto mb-4" />
      <p class="text-muted-foreground mb-4">{{ error }}</p>
      <Button variant="outline" @click="reload">重试</Button>
    </div>

    <!-- 空状态 -->
    <div v-if="isLoaded && contents.length === 0 && !error" v-scroll-reveal class="text-center py-16">
      <Icon name="lucide:rss" class="size-16 text-muted-foreground/30 mx-auto mb-4" />
      <p class="text-muted-foreground">暂无订阅文章</p>
      <p class="text-sm text-muted-foreground mt-2">请先在后台添加订阅源并更新</p>
    </div>

    <!-- 主内容区 -->
    <div v-if="isLoaded && contents.length > 0" class="flex gap-6">
      <!-- 左侧订阅源列表 -->
      <aside v-scroll-reveal class="hidden md:block w-12 lg:w-16 shrink-0">
        <div
          ref="sidebarRef"
          class="sidebar-fade sticky top-22 flex flex-col gap-2 overflow-y-auto overflow-x-hidden h-fit max-h-[calc(100vh-8rem)] pr-1 scrollbar-hide"
          :class="{ 'fade-top': !atStart, 'fade-bottom': !atEnd }"
        >
          <button
            v-tooltip.right="'全部订阅'"
            :data-glow="!selectedSourceId ? 'solid-pill' : 'blue-pill'"
            :class="[
              'flex shrink-0 items-center justify-center w-10 h-10 aspect-square lg:w-11 lg:h-11 rounded-lg transition-all duration-300 border-2 cursor-pointer',
              !selectedSourceId
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30 border-blue-400'
                : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700',
            ]"
            @click="clearFilter"
          >
            <Icon name="lucide:layout-grid" class="size-4 lg:size-5" />
          </button>

          <!-- 订阅源列表 -->
          <button
            v-for="subscribe in displayedSubscribes"
            :key="subscribe.id"
            v-tooltip.right="subscribe.name"
            :data-glow="selectedSourceId === subscribe.id ? 'solid-pill' : 'blue-pill'"
            :class="[
              'flex shrink-0 items-center justify-center w-10 h-10 aspect-square lg:w-11 lg:h-11 rounded-lg overflow-hidden transition-all border-2 cursor-pointer',
              selectedSourceId === subscribe.id
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30 border-blue-400'
                : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700',
            ]"
            @click="selectSubscribe(subscribe.id)"
          >
            <!-- 头像 -->
            <template v-if="subscribe.avatar">
              <img :src="subscribe.avatar" :alt="subscribe.name" class="w-full h-full object-cover" loading="lazy" />
            </template>
            <template v-else>
              <span class="font-semibold text-xs lg:text-sm">
                {{ subscribe.name.charAt(0) }}
              </span>
            </template>
          </button>

          <!-- 展开 / 收起按钮 -->
          <button
            v-if="remainingCount > 0 && !isExpanded"
            key="expand-subscribes"
            v-tooltip.right="expandTooltip"
            data-glow="blue-pill"
            class="flex shrink-0 items-center justify-center w-10 h-10 aspect-square lg:w-11 lg:h-11 rounded-lg transition-all duration-300 border-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 relative overflow-hidden cursor-pointer"
            @click="toggleExpanded($event)"
          >
            <span class="font-semibold text-xs lg:text-sm text-slate-600 dark:text-slate-400"> +{{ remainingCount }} </span>
          </button>

          <button
            v-else-if="remainingCount > 0"
            key="collapse-subscribes"
            v-tooltip.right="collapseTooltip"
            data-glow="blue-pill"
            class="flex shrink-0 items-center justify-center w-10 h-10 aspect-square lg:w-11 lg:h-11 rounded-lg transition-all duration-300 border-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 relative overflow-hidden cursor-pointer"
            @click="toggleExpanded($event)"
          >
            <span class="font-semibold text-xs lg:text-sm text-red-500 dark:text-red-400"> × </span>
          </button>
        </div>
      </aside>

      <!-- 右侧文章列表 -->
      <main class="flex-1 min-w-0">
        <!-- 文章列表 -->
        <div :key="animationKey" class="space-y-6">
          <article
            v-for="content in filteredContents"
            :key="content.id"
            v-scroll-reveal
            data-glow
            class="border border-gray-200 dark:border-gray-700 rounded-lg p-5 dark:transition-all bg-white dark:bg-slate-800/50"
          >
            <div class="flex items-start gap-4 md:gap-3">
              <!-- 订阅源头像（桌面 ≥ md：左侧列；窄屏移到正文摘要下方） -->
              <button class="shrink-0 hidden md:block" :title="content.subscribeName" @click="selectSubscribe(content.subscribeId)">
                <Avatar class="size-10">
                  <AvatarImage v-if="content.subscribeAvatar" :src="content.subscribeAvatar" />
                  <AvatarFallback>{{ content.subscribeName?.charAt(0) || "?" }}</AvatarFallback>
                </Avatar>
              </button>

              <!-- 文章内容 -->
              <div class="flex-1 min-w-0">
                <!-- 桌面专属：昵称+时间行；窄屏隐藏（挪到摘要下方） -->
                <div class="hidden items-center gap-2 mb-1.5 flex-wrap md:flex">
                  <span class="text-sm text-slate-600 dark:text-slate-400">{{ content.subscribeName }}</span>
                  <span v-if="content.pubDate" class="text-xs text-slate-500 dark:text-slate-500">
                    {{ formatDate(content.pubDate) }}
                  </span>
                </div>
                <a :href="content.link || undefined" target="_blank" rel="noopener noreferrer" class="block group">
                  <h2
                    class="text-lg font-semibold text-gray-900 dark:text-gray-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors line-clamp-2"
                  >
                    {{ content.title }}
                  </h2>
                </a>
                <p v-if="content.description" class="text-sm text-slate-600 dark:text-slate-400 mt-2 line-clamp-2">
                  {{ truncateDescription(content.description) }}
                </p>

                <!-- 窄屏专属：头像+昵称+时间（+外链）一行，置于正文摘要下方；桌面 ≥ md 隐藏 -->
                <div class="flex items-center gap-2 mt-3 md:hidden">
                  <button class="shrink-0" :title="content.subscribeName" @click="selectSubscribe(content.subscribeId)">
                    <Avatar class="size-5!">
                      <AvatarImage v-if="content.subscribeAvatar" :src="content.subscribeAvatar" />
                      <AvatarFallback>{{ content.subscribeName?.charAt(0) || "?" }}</AvatarFallback>
                    </Avatar>
                  </button>
                  <span class="text-xs text-slate-600 dark:text-slate-400 min-w-0 truncate">{{ content.subscribeName }}</span>
                  <span v-if="content.pubDate" class="shrink-0 text-xs text-slate-500 dark:text-slate-500">
                    {{ formatDate(content.pubDate) }}
                  </span>
                  <a
                    :href="content.link || undefined"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="shrink-0 ml-auto text-slate-500 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                    :title="content.title"
                  >
                    <Icon name="lucide:external-link" class="size-4" />
                  </a>
                </div>
              </div>

              <!-- 封面（有则显示；桌面 ≥ sm 右侧缩略图） -->
              <div v-if="content.cover && coverErrorOf(content)" class="shrink-0 hidden sm:flex flex-col self-center w-28">
                <a
                  :href="content.link || undefined"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="group/cover overflow-hidden rounded-[15px] border border-slate-200 dark:border-slate-700 h-18 w-28 flex items-center justify-center bg-slate-100 dark:bg-slate-700"
                  :title="content.title"
                >
                  <span class="text-xl font-bold leading-none text-slate-400 dark:text-slate-500">{{
                    content.title.trim().charAt(0) || "?"
                  }}</span>
                </a>
                <span
                  class="mt-1 text-[10px] leading-tight text-red-500 dark:text-red-400 truncate"
                  :title="`封面加载失败：${coverErrorOf(content)}`"
                >
                  封面加载失败：{{ coverErrorOf(content) }}
                </span>
              </div>
              <a
                v-else-if="content.cover"
                data-glow
                data-glow-image
                :href="content.link || undefined"
                target="_blank"
                rel="noopener noreferrer"
                class="shrink-0 hidden sm:block group/cover self-center overflow-hidden rounded-[15px] border border-slate-200 dark:border-slate-700"
                :title="content.title"
              >
                <img
                  :key="coverRetryIds.has(content.id) ? 'retry' : 'first'"
                  :src="content.cover"
                  :alt="content.title"
                  :referrerpolicy="coverRetryIds.has(content.id) ? 'no-referrer' : undefined"
                  :data-subscribe-cover="content.id"
                  loading="lazy"
                  class="h-18 w-28 object-cover bg-slate-100 transition-transform duration-300 group-hover/cover:scale-[1.03] dark:bg-slate-700"
                  @error="onCoverError(content)"
                />
              </a>

              <!-- 外部链接图标（桌面 ≥ md：右侧列；窄屏挪到下方 meta 行，上方已隐藏） -->
              <a
                :href="content.link || undefined"
                target="_blank"
                rel="noopener noreferrer"
                class="shrink-0 text-slate-500 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors mt-1 hidden md:block"
                :title="content.title"
              >
                <Icon name="lucide:external-link" class="size-5" />
              </a>
            </div>
          </article>

          <!-- 筛选后无结果 -->
          <div v-if="filteredContents.length === 0 && selectedSourceId" v-scroll-reveal class="text-center py-12">
            <Icon name="lucide:file-question" class="size-12 text-muted-foreground/30 mx-auto mb-3" />
            <p class="text-muted-foreground">该订阅源暂无文章</p>
          </div>
        </div>
      </main>
    </div>
  </div>
</template>

<style scoped>
/* 注册为 <length> 才能让 CSS 变量参与 transition 过渡 */
@property --fade-top {
  syntax: "<length>";
  inherits: false;
  initial-value: 0px;
}
@property --fade-bottom {
  syntax: "<length>";
  inherits: false;
  initial-value: 0px;
}

/* 侧栏上下羽化边缘：默认不羽化，滚动到有隐藏内容时按需开启对应一端 */
.sidebar-fade {
  --fade-top: 0px;
  --fade-bottom: 0px;
  -webkit-mask-image: linear-gradient(
    to bottom,
    transparent 0,
    #000 var(--fade-top),
    #000 calc(100% - var(--fade-bottom)),
    transparent 100%
  );
  mask-image: linear-gradient(to bottom, transparent 0, #000 var(--fade-top), #000 calc(100% - var(--fade-bottom)), transparent 100%);
  transition:
    --fade-top 0s ease,
    --fade-bottom 0s ease;
}

.sidebar-fade.fade-top {
  --fade-top: 1.75rem;
}

.sidebar-fade.fade-bottom {
  --fade-bottom: 1.75rem;
}

/* 隐藏滚动条 */
.scrollbar-hide {
  -ms-overflow-style: none !important;
  scrollbar-width: none !important;
}

.scrollbar-hide::-webkit-scrollbar {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
}

/* 细滚动条样式 */
aside div::-webkit-scrollbar {
  width: 4px;
}

aside div::-webkit-scrollbar-track {
  background: transparent;
}

aside div::-webkit-scrollbar-thumb {
  background-color: rgb(229 231 235);
  border-radius: 4px;
  transition: background-color 0.2s;
}

aside div::-webkit-scrollbar-thumb:hover {
  background-color: rgb(203 213 225);
}

.dark aside div::-webkit-scrollbar-thumb {
  background-color: rgb(55 65 81);
}

.dark aside div::-webkit-scrollbar-thumb:hover {
  background-color: rgb(75 85 99);
}
</style>
