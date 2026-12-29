<script setup lang="ts">
import { printWelcomeBanner } from "#shared/welcome-banner";
import { prefersReducedMotion } from "~/composables/useReducedMotion";
import { siteConfig } from "~~/site.config";

const route = useRoute();
const { buildHash, siteUrl } = useSiteSettings();

// 构建哈希：走 /api/site 下发（非 public，不进 __NUXT__ 的 runtimeConfig），SSR 插件预取，供 meta 展示。
useHead({ meta: [{ name: "build-hash", content: computed(() => buildHash.value ?? "") }] });

// 应用滚动条主题
useScrollbarTheme();

// 判断是否是前台页面（非后台）
const isFrontend = computed(() => !route.path.startsWith("/admin") && route.path !== "/login");
const showFirstLoading = ref(true);
// 页面已就绪 → 加载器进度冲 100% 并播放像素网格揭示
const firstLoadingReady = ref(false);
const firstLoadingDone = ref(false);

function revealScrollElements() {
  document.querySelectorAll("[data-scroll-reveal]:not([data-revealed])").forEach(el => {
    // 首屏内元素只淡入不位移（此时 translateY 仍待归零，用位移量反推原位置）
    const shift = Number.parseFloat((el as HTMLElement).style.getPropertyValue("--scroll-reveal-y")) || 30;
    const rect = el.getBoundingClientRect();
    const docTop = rect.top + window.scrollY - shift;
    const docBottom = rect.bottom + window.scrollY - shift;
    // 视口外的元素留给 IntersectionObserver：全量标记会让全站滚动渐入一次性失效
    if (docTop >= window.innerHeight || docBottom <= 0) return;
    el.setAttribute("data-no-transform", "");
    el.setAttribute("data-revealed", "");
  });
}

// 页面切换像素瓦片：cover 盖住旧页 → 新页就绪 → reveal 露出新页
const tilesPhase = ref<"idle" | "cover" | "reveal">("idle");
let tilesCovered = false;
let pendingTileReveal = false;

function startTileTransition() {
  if (prefersReducedMotion()) return;
  tilesCovered = false;
  pendingTileReveal = false;
  tilesPhase.value = "cover";
}

function onTilesCovered() {
  tilesCovered = true;
  if (pendingTileReveal) {
    pendingTileReveal = false;
    tilesPhase.value = "reveal";
  }
}

function onTilesFinished() {
  tilesCovered = false;
  pendingTileReveal = false;
  tilesPhase.value = "idle";
}

function revealTileTransition() {
  if (tilesPhase.value === "idle") return;
  if (tilesCovered) {
    tilesPhase.value = "reveal";
  } else {
    pendingTileReveal = true;
  }
}

// 网格揭示播完：卸载加载器再显示正文
function onFirstLoadingDone() {
  revealScrollElements();
  firstLoadingDone.value = true;
  showFirstLoading.value = false;
  window.removeEventListener("keydown", onFirstLoadingKeydown);
}

// 点击遮罩 / 按 Esc：立即完成（跳过揭幕过程）
function skipFirstLoading() {
  if (firstLoadingDone.value) return;
  revealScrollElements();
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
// 最近一次触发渐出的目标 path。afterEach 失败回滚时比对它：只有当失败的导航仍是
// 最近一次渐出目标、且没有更新的导航接手时才回滚，避免「旧导航失败」误伤「新导航过渡」。
let pendingFadePath: string | null = null;

// 启动渐出：#main 透明度置 0。由 router.beforeEach 调用，
// 让点击瞬间就渐出——不必等 Vue Router 下载新页 chunk、跑 setup 挂起 Suspense。
// （原实现挂在 page:start，而 page:start 绑在 Suspense onPending，要等 chunk 下完才触发，
//  生产环境首访每页都要现下 JS/CSS chunk，且导航按钮用 router.push 无 NuxtLink 预取，
//  导致「点击后肉眼可见等一下才渐出」。）
function startFadeOut() {
  // 清除之前的定时器
  if (loadingTimeoutTimer) {
    clearTimeout(loadingTimeoutTimer);
    loadingTimeoutTimer = null;
  }
  if (fadeOutTimer) {
    clearTimeout(fadeOutTimer);
    fadeOutTimer = null;
  }

  // 重置状态
  showPageLoading.value = true;
  showLoadingTimeout.value = false;
  isPageTransitioning.value = true;
  transitionStartTime = Date.now();
  startTileTransition();

  mainOpacity.value = 0;

  // 设置定时器，500ms 后显示加载提示（超过 fadeDuration，渐出期不会误显）
  loadingTimeoutTimer = setTimeout(() => {
    showLoadingTimeout.value = true;
  }, 500);
}

// 取消渐出（导航被中止/重复且无新导航接手）：还原透明度，避免页面卡在渐出态。
function cancelFadeOut() {
  if (loadingTimeoutTimer) {
    clearTimeout(loadingTimeoutTimer);
    loadingTimeoutTimer = null;
  }
  if (fadeOutTimer) {
    clearTimeout(fadeOutTimer);
    fadeOutTimer = null;
  }
  pendingFadePath = null;
  showPageLoading.value = false;
  showLoadingTimeout.value = false;
  isPageTransitioning.value = false;
  tilesPhase.value = "idle";
  tilesCovered = false;
  pendingTileReveal = false;
  mainOpacity.value = 1;
}

router.beforeEach((to, from) => {
  // 仅客户端 SPA 导航触发（首屏 hydration 走 first-loading 遮罩，无旧页可渐出），
  // 且路径真正变化时才渐出（hash/query-only 不触发，与原 page:start 行为一致）。
  if (import.meta.client && !nuxtApp.isHydrating && to.path !== from.path) {
    pendingFadePath = to.path;
    startFadeOut();
  }
});

router.afterEach((to, _from, failure) => {
  // 导航失败（中止/取消/重复）且仍是最近一次渐出目标 → 回滚；
  // 若已有更新的导航接手（pendingFadePath 已指向新目标），则忽略，避免误回滚新过渡。
  if (failure && pendingFadePath === to.path) {
    cancelFadeOut();
  }
});

// page:start（新页 Suspense 挂起）不再承担渐出触发——渐出已在 beforeEach 提前启动，
// transitionStartTime 记录的是点击时刻。这里保留空钩子：若在此重置 transitionStartTime，
// 会把「点击→新页挂起」之间的 chunk 下载耗时抹掉，破坏 page:finish 的剩余时长计算。
nuxtApp.hook("page:start", () => {
  // no-op：渐出已在 router.beforeEach 启动
});

// 监听页面加载完成
nuxtApp.hook("page:finish", () => {
  // 清除加载超时定时器
  if (loadingTimeoutTimer) {
    clearTimeout(loadingTimeoutTimer);
    loadingTimeoutTimer = null;
  }
  pendingFadePath = null;

  // 计算已过时间（自点击时刻起，含 chunk 下载/数据请求，故首次访问慢页也能正确判定渐出已耗尽）
  const elapsedTime = Date.now() - transitionStartTime;
  const remainingFadeOutTime = Math.max(0, FADE_OUT_DURATION - elapsedTime);

  // 如果页面加载很快（淡出动画未完成），需要等待淡出完成
  if (remainingFadeOutTime > 0 && isFrontend.value) {
    fadeOutTimer = setTimeout(() => {
      finishPageTransition();
    }, remainingFadeOutTime);
  } else {
    // 淡出已完成或后台页面，直接显示内容
    finishPageTransition();
  }

  function finishPageTransition() {
    // 等待 Vue 更新 DOM 后再淡入，避免样式冲突
    nextTick(() => {
      showLoadingTimeout.value = false;
      showPageLoading.value = false;
      isPageTransitioning.value = false;
      mainOpacity.value = 1;
      revealTileTransition();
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
    <div class="min-h-screen flex flex-col">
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

  <!-- 页面加载超时提示：仅前台显示。前台 <main> 渐出到 opacity:0 后再显（500ms > fadeDuration），
       提示落在空白背景上；后台 <NuxtPage> 无渐出，旧页仍可见，叠加提示会和页面内容重叠，故后台不显。 -->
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
