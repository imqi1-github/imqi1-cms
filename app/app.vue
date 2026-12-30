<script setup lang="ts">
import { printWelcomeBanner } from "#shared/welcome-banner";
import { markPageEntering, markPageVisible } from "~/directives/scrollReveal";
import { pageTransitionActive, setPageTransitionActive } from "~/composables/usePageTransitionState";
import { prefersReducedMotion } from "~/composables/useReducedMotion";
import { siteConfig } from "~~/site.config";

const route = useRoute();
const { buildHash, siteUrl } = useSiteSettings();

// 构建哈希：走 /api/site 下发（非 public，不进 __NUXT__ 的 runtimeConfig），SSR 插件预取，供 meta 展示。
useHead({ meta: [{ name: "build-hash", content: computed(() => buildHash.value ?? "") }] });

// 应用滚动条主题
useScrollbarTheme();

// 判断是否是前台页面（非后台）
const isFrontendPath = (path: string) => !path.startsWith("/admin") && path !== "/login";
const isFrontend = computed(() => isFrontendPath(route.path));
const showFirstLoading = ref(true);
// 页面已就绪 → 加载器进度冲 100% 并播放像素网格揭示
const firstLoadingReady = ref(false);
const firstLoadingDone = ref(false);

// 页面切换像素瓦片：cover 盖住旧页 → 新页就绪 → reveal 露出新页
const tilesPhase = ref<"idle" | "cover" | "reveal">("idle");
let tilesCovered = false;
let pendingTileReveal = false;
let pendingNavToken: symbol | null = null;
let confirmedNavToken: symbol | null = null;

function startTileTransition() {
  if (prefersReducedMotion()) return;
  cancelRevealWhenCalm();
  pendingTileReveal = false;
  setPageTransitionActive(true);
  if (tilesPhase.value === "cover") return;
  tilesCovered = false;
  tilesPhase.value = "cover";
}

// 路由守卫在普通模式下等像素瓦片盖满后再放行导航
const tileCoverWaiters = new Map<symbol, () => void>();
const TILE_COVER_MAX_WAIT = 1500;

function resolveTileCoverWaiters() {
  const waiters = [...tileCoverWaiters.values()];
  tileCoverWaiters.clear();
  for (const resolve of waiters) resolve();
}

function waitForTilesCovered(token: symbol): Promise<void> {
  if (tilesCovered) return Promise.resolve();
  return new Promise<void>(resolve => {
    tileCoverWaiters.set(token, resolve);
    // 标签页不可见或动画异常时不让导航永久挂起
    setTimeout(() => {
      if (!tileCoverWaiters.delete(token)) return;
      if (pendingNavToken === token && tilesPhase.value === "cover") tilesCovered = true;
      resolve();
    }, TILE_COVER_MAX_WAIT);
  });
}

function onTilesCovered() {
  if (tilesPhase.value !== "cover") return;
  tilesCovered = true;
  resolveTileCoverWaiters();
  if (pendingTileReveal && pendingNavToken) {
    const token = pendingNavToken;
    pendingTileReveal = false;
    scheduleRevealWhenCalm(token);
  }
}

function onTilesFinished() {
  if (tilesPhase.value !== "reveal") return;
  tilesCovered = false;
  pendingTileReveal = false;
  cancelRevealWhenCalm();
  tilesPhase.value = "idle";
  pendingNavToken = null;
  confirmedNavToken = null;
  setPageTransitionActive(false);
  markPageVisible();
}

// 瓦片盖满后主线程可能还在挂载新页、跑数据回调后的首帧布局/绘制（尤其 /about、/map）：
// 此时立刻起 reveal，瓦片动画会被这些长任务挤成一卡一卡。遮罩已全盖住，先等主线程安静
// （一段时间内没有 longtask、rAF 间隔正常）再放 reveal；最多等 REVEAL_CALM_MAX_WAIT 防止无限等。
let calmRaf = 0;
let calmObserver: PerformanceObserver | null = null;

const REVEAL_CALM_QUIET_MS = 120;
const REVEAL_CALM_MAX_WAIT = 700;

function cancelRevealWhenCalm() {
  if (calmRaf) {
    cancelAnimationFrame(calmRaf);
    calmRaf = 0;
  }
  if (calmObserver) {
    calmObserver.disconnect();
    calmObserver = null;
  }
}

function scheduleRevealWhenCalm(token: symbol) {
  if (pendingNavToken !== token) return;
  cancelRevealWhenCalm();
  const startAt = performance.now();
  let lastLongTaskEnd = startAt;
  if (typeof PerformanceObserver !== "undefined") {
    try {
      calmObserver = new PerformanceObserver(list => {
        const entries = list.getEntries();
        lastLongTaskEnd = Math.max(lastLongTaskEnd, entries[entries.length - 1]!.startTime + entries[entries.length - 1]!.duration);
      });
      calmObserver.observe({ entryTypes: ["longtask"] });
    } catch {
      calmObserver = null;
    }
  }
  let ref = performance.now();
  const step = (now: number) => {
    calmRaf = 0;
    if (pendingNavToken !== token || tilesPhase.value !== "cover" || !tilesCovered) {
      cancelRevealWhenCalm();
      return;
    }
    const frameJanky = now - ref > 24;
    if (frameJanky) lastLongTaskEnd = Math.max(lastLongTaskEnd, now);
    ref = now;
    const quietFor = performance.now() - lastLongTaskEnd;
    if (quietFor >= REVEAL_CALM_QUIET_MS || performance.now() - startAt >= REVEAL_CALM_MAX_WAIT) {
      cancelRevealWhenCalm();
      tilesPhase.value = "reveal";
      return;
    }
    calmRaf = requestAnimationFrame(step);
  };
  calmRaf = requestAnimationFrame(step);
}

function revealTileTransition(token: symbol) {
  if (pendingNavToken !== token) return;
  if (tilesPhase.value === "idle") {
    pendingNavToken = null;
    confirmedNavToken = null;
    setPageTransitionActive(false);
    markPageVisible();
    return;
  }
  if (tilesPhase.value === "reveal") return;
  if (tilesCovered) scheduleRevealWhenCalm(token);
  else pendingTileReveal = true;
}

// 网格揭示播完：卸载加载器再显示正文
function onFirstLoadingDone() {
  markPageVisible();
  firstLoadingDone.value = true;
  showFirstLoading.value = false;
  window.removeEventListener("keydown", onFirstLoadingKeydown);
}

// 点击遮罩 / 按 Esc：立即完成（跳过揭幕过程）
function skipFirstLoading() {
  if (firstLoadingDone.value) return;
  markPageVisible();
  firstLoadingDone.value = true;
  showFirstLoading.value = false;
  window.removeEventListener("keydown", onFirstLoadingKeydown);
}

function onFirstLoadingKeydown(event: KeyboardEvent) {
  if ((event.key === "Escape" || event.key === "Esc") && showFirstLoading.value) {
    skipFirstLoading();
  }
}

// 页面加载状态
const showPageLoading = ref(false);
const showLoadingTimeout = ref(false);
let loadingTimeoutTimer: ReturnType<typeof setTimeout> | null = null;

// 页面过渡状态
const isPageTransitioning = ref(false);
const mainOpacity = ref(1);
let transitionStartTime = 0;
let fadeOutTimer: ReturnType<typeof setTimeout> | null = null;
const FADE_OUT_DURATION = siteConfig.pages.transition.fadeDuration; // 淡出动画时长

// 监听页面开始加载
const nuxtApp = useNuxtApp();

const router = useRouter();
const navTokens = new WeakMap<object, symbol>();
const pageComponentTokens = new WeakMap<object, symbol>();

// 点击即启动淡出，覆盖下载 chunk 与页面 setup 的等待时间
function startFadeOut(token: symbol) {
  if (loadingTimeoutTimer) {
    clearTimeout(loadingTimeoutTimer);
    loadingTimeoutTimer = null;
  }
  if (fadeOutTimer) {
    clearTimeout(fadeOutTimer);
    fadeOutTimer = null;
  }

  resolveTileCoverWaiters();
  pendingNavToken = token;
  confirmedNavToken = null;
  showPageLoading.value = true;
  showLoadingTimeout.value = false;
  isPageTransitioning.value = true;
  transitionStartTime = Date.now();

  if (prefersReducedMotion()) {
    cancelRevealWhenCalm();
    pendingTileReveal = false;
    tilesCovered = false;
    if (tilesPhase.value !== "idle") tilesPhase.value = "idle";
    setPageTransitionActive(false);
    mainOpacity.value = 0;
  } else {
    mainOpacity.value = 1;
    startTileTransition();
  }

  loadingTimeoutTimer = setTimeout(() => {
    if (pendingNavToken === token) showLoadingTimeout.value = true;
  }, 500);
}

// 导航失败且没有新导航接手时回滚过渡状态
function cancelFadeOut() {
  if (loadingTimeoutTimer) {
    clearTimeout(loadingTimeoutTimer);
    loadingTimeoutTimer = null;
  }
  if (fadeOutTimer) {
    clearTimeout(fadeOutTimer);
    fadeOutTimer = null;
  }
  pendingNavToken = null;
  confirmedNavToken = null;
  showPageLoading.value = false;
  showLoadingTimeout.value = false;
  isPageTransitioning.value = false;
  cancelRevealWhenCalm();
  resolveTileCoverWaiters();
  tilesPhase.value = "idle";
  tilesCovered = false;
  pendingTileReveal = false;
  setPageTransitionActive(false);
  mainOpacity.value = 1;
  markPageVisible();
}

// Vue Router NavigationFailureType.duplicated：目标与当前路由相同被直接拒绝，
// 不会进 beforeEach，但会进 afterEach。点同一链接/双击/慢网重复点都会产生它，
// 首次导航仍会正常完成——不能把它当成失败回滚（否则像素转场被掐掉、页面直接出现）。
const DUPLICATED_FAILURE = 16;

router.beforeEach((to, from) => {
  // 仅客户端前台 SPA 导航触发（首屏 hydration 走 first-loading 遮罩，无旧页；
  // hash/query-only 不触发；前后台互切不走转场）。
  if (import.meta.client && !nuxtApp.isHydrating && to.path !== from.path && isFrontendPath(to.path) && isFrontendPath(from.path)) {
    const token = Symbol("nav");
    navTokens.set(to, token);
    markPageEntering();
    startFadeOut(token);
    // 挡住导航直到旧页交棒时机成熟：普通模式等像素瓦片完全盖满（旧页不被淡出）；
    // 减少动效模式等旧页淡出完成（新页在 opacity 0 下挂载，随后 page:finish 淡入）。
    if (prefersReducedMotion()) {
      return new Promise<void>(resolve => setTimeout(resolve, FADE_OUT_DURATION));
    }
    return waitForTilesCovered(token);
  }
});

router.afterEach((to, _from, failure) => {
  if (failure) {
    if (failure.type === DUPLICATED_FAILURE) return;
    const token = navTokens.get(to);
    if (token && token === pendingNavToken) cancelFadeOut();
    return;
  }
  const token = navTokens.get(to);
  if (token && token === pendingNavToken) confirmedNavToken = token;
});

// 记录 page:start 的 VNode token，同时不重置点击时记录的 transitionStartTime
nuxtApp.hook("page:start", Component => {
  if (!Component || typeof Component !== "object") return;
  const token = confirmedNavToken ?? navTokens.get(router.currentRoute.value);
  if (token) pageComponentTokens.set(Component, token);
});

nuxtApp.hook("page:finish", Component => {
  const componentToken = Component && typeof Component === "object" ? pageComponentTokens.get(Component) : undefined;
  const token = componentToken ?? confirmedNavToken;
  if (!token || token !== pendingNavToken) return;
  const activeToken = token;
  confirmedNavToken = null;

  if (loadingTimeoutTimer) {
    clearTimeout(loadingTimeoutTimer);
    loadingTimeoutTimer = null;
  }

  const elapsedTime = Date.now() - transitionStartTime;
  const remainingFadeOutTime = Math.max(0, FADE_OUT_DURATION - elapsedTime);

  if (remainingFadeOutTime > 0 && isFrontend.value && mainOpacity.value === 0) {
    fadeOutTimer = setTimeout(() => {
      if (pendingNavToken !== activeToken) return;
      finishPageTransition();
    }, remainingFadeOutTime);
  } else {
    finishPageTransition();
  }

  function finishPageTransition() {
    if (pendingNavToken !== activeToken) return;
    nextTick(() => {
      if (pendingNavToken !== activeToken) return;
      showLoadingTimeout.value = false;
      showPageLoading.value = false;
      isPageTransitioning.value = false;
      mainOpacity.value = 1;
      revealTileTransition(activeToken);
    });
  }
});

// 提供给子组件
provide("pageLoading", readonly(showPageLoading));

// 全局 SEO 元信息（仅动态内容）
useHead({
  link: [
    {
      rel: "canonical",
      href: computed(() => siteUrl.value + route.path),
    },
  ],
  meta: [
    {
      property: "og:url",
      content: computed(() => siteUrl.value + route.path),
    },
  ],
  // 首屏遮罩兜底脚本：在 Vue 挂载之前就以原生 <script> 执行，独立于水合。
  // 1) 按 Esc 关闭；2) 页面 load 后若遮罩仍在（Vue 水合失败 / onMounted 未触发），
  //    10s 后自动关闭并显现所有滚动渐入元素——保证遮罩永不卡死、内容永不可见。
  //    生产 CSP 允许 'unsafe-inline'（server/utils/csp.ts），dev 不投递 CSP，均可执行。
  script: [
    {
      tagPosition: "head",
      innerHTML: `(function(){
        function hide(){
          var el=document.getElementById('first-loading');
          if(!el)return;
          document.documentElement.classList.remove('site-loader-active');
          var els=document.querySelectorAll('[data-scroll-reveal]:not([data-revealed])');
          for(var i=0;i<els.length;i++){els[i].setAttribute('data-revealed','');}
          el.style.display='none';
        }
        document.addEventListener('click',function(e){
          var t=e.target;
          while(t&&t!==document){ if(t.id==='first-loading'){hide();return;} t=t.parentNode; }
        },true);
        document.addEventListener('keydown',function(e){
          if((e.key==='Escape'||e.key==='Esc')&&document.getElementById('first-loading')){hide();}
        });
        setTimeout(hide,15000);
        window.addEventListener('load',function(){setTimeout(hide,10000);});
      })();`,
    },
  ],
  // 无 JS 环境：onclick 与兜底脚本都依赖 JS，遮罩将永久停留、滚动渐入元素永不可见。
  // 这里直接显现内容，避免 no-JS 用户面对空白页。
  noscript: [
    {
      innerHTML:
        "<style>#first-loading{display:none !important}[data-scroll-reveal]{opacity:1 !important;transform:none !important}</style>",
    },
  ],
});

// 滚动到 Hash 对应的元素
function scrollToHash() {
  if (!import.meta.client) return;

  const hash = route.hash;
  if (!hash) return;

  // 移除 # 符号
  const id = hash.slice(1);
  if (!id) return;

  // 等待 DOM 更新完成
  nextTick(() => {
    const element = document.getElementById(id);
    if (element) {
      // 导航栏高度偏移（pt-20 = 5rem = 80px）
      const offset = 90;
      const elementPosition = element.getBoundingClientRect().top;
      const offsetPosition = elementPosition + window.pageYOffset - offset;

      window.scrollTo({
        top: offsetPosition,
        behavior: "smooth",
      });
    }
  });
}

// 监听路由变化，处理 Hash 滚动
watch(
  () => route.hash,
  () => {
    scrollToHash();
  },
  { immediate: true },
);

onMounted(() => {
  if (prefersReducedMotion()) {
    skipFirstLoading();
  } else {
    // 首屏加载完成（已达 onMounted）：驱动加载器冲向 100% 并播放网格揭示
    firstLoadingReady.value = true;
    window.addEventListener("keydown", onFirstLoadingKeydown);
  }
  printWelcomeBanner();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onFirstLoadingKeydown);
});
</script>

<template>
  <!-- 首次加载：全屏像素网格揭示，结束后露出正文 -->
  <SiteLoader v-if="showFirstLoading && isFrontend" :ready="firstLoadingReady" @done="onFirstLoadingDone" @skip="skipFirstLoading" />

  <!-- 前台布局：Header 和 Footer 不刷新 -->
  <template v-if="isFrontend">
    <div class="min-h-screen flex flex-col" :class="{ 'reveal-instant': pageTransitionActive }">
      <a
        href="#main"
        class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10000 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-blue-600 focus:text-white focus:shadow-lg focus:outline-none"
      >
        跳转到主要内容
      </a>
      <SiteHeader />
      <main
        id="main"
        tabindex="-1"
        class="bg-white dark:bg-slate-950 flex pt-20 px-5 pb-10 grow z-1"
        :style="{
          transition: `opacity ${siteConfig.pages.transition.fadeDuration}ms ease`,
          opacity: mainOpacity,
        }"
      >
        <NuxtPage class="font-serif font-[450] grow min-w-0" />
      </main>
      <SiteFooter class="font-serif font-[450]" />
      <PageTiles :phase="tilesPhase" @covered="onTilesCovered" @finished="onTilesFinished" />
    </div>
  </template>

  <!-- 后台布局：直接显示页面 -->
  <template v-else>
    <NuxtPage />
  </template>

  <!-- 页面加载超时提示仅前台显示：后台无转场遮罩，叠加提示会覆盖页面内容。 -->
  <div v-if="showLoadingTimeout && isFrontend" class="fixed inset-0 z-40 pointer-events-none flex items-center justify-center">
    <div class="flex items-center gap-4">
      <PixelSpinner :cell="6" tone="brand" />
      <div>
        <h3 class="text-lg font-medium text-gray-900 dark:text-gray-100 font-serif">页面加载中...</h3>
      </div>
    </div>
  </div>

  <Toaster />
  <LazyContextMenu class="right-button" />
  <FrontNotification />
  <!-- 悬浮滚动条：根滚动条不占宽度，右侧自绘细条 -->
  <OverlayScrollbar />
  <!-- 全局图片灯箱：渲染进 <dialog> top layer，故放在 <main> 之外也无需担心祖先 transform -->
  <Lightbox />
</template>

<style scoped>
/* 首次加载遮罩：提升合成层，降低低端设备上的退化 */
#first-loading {
  will-change: opacity;
}
</style>
