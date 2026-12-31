import type { SiteSettings } from "~/types/composables/setting";
import { siteConfig } from "~~/site.config";
import { SITE_STATE_KEYS } from "#shared/constants";

// 加载状态（模块级，仅客户端有意义）
const isLoadingSettings = ref(false);
const errorSettings = ref<string | null>(null);
let fetchPromise: Promise<SiteSettings> | null = null;

// 获取站点设置
async function fetchSiteSettings(): Promise<SiteSettings> {
  // 站点设置存于 useState：SSR 插件预取后随 payload 传到客户端，
  // hydrate 时已有值，故首屏不闪烁、客户端也不会再发 /api/site 请求。
  const siteSettings = useState<SiteSettings | null>(SITE_STATE_KEYS.settings, () => null);
  const buildHash = useState<string | null>(SITE_STATE_KEYS.buildHash, () => null);
  const miniQrEnabled = useState<boolean>(SITE_STATE_KEYS.miniQrEnabled, () => false);

  // 已有值（SSR 预取 / 之前已加载）直接返回，不发请求
  if (siteSettings.value) {
    return siteSettings.value;
  }

  // 服务端由 site-settings.server 插件直连数据库预取；若到这里仍无值，
  // 说明预取失败，返回空对象兜底而不发 HTTP（SSR 走 /api/site 会被 referer-check 拦成 403）。
  // 实际消费方会按字段读取，空对象不会抛 TypeError（曾因返回 null 且强转 SiteSettings 导致 SSR 崩溃）。
  if (import.meta.server) {
    return (siteSettings.value ?? {}) as SiteSettings;
  }

  // 正在加载，复用同一个 Promise
  if (fetchPromise) {
    return fetchPromise;
  }

  isLoadingSettings.value = true;
  errorSettings.value = null;

  fetchPromise = (async () => {
    try {
      // 客户端普通 $fetch：浏览器请求自带 referer，可过 referer-check
      const response = await $fetch("/api/site");
      if (response.success) {
        siteSettings.value = response.data;
        buildHash.value = response.buildHash ?? null;
        miniQrEnabled.value = response.miniQrEnabled ?? false;
        return response.data;
      } else {
        throw new Error("Invalid response format");
      }
    } catch (error) {
      errorSettings.value = error instanceof Error ? error.message : "获取站点设置失败";
      console.error("获取站点设置失败:", error);
      throw error;
    } finally {
      isLoadingSettings.value = false;
      fetchPromise = null;
    }
  })();

  return fetchPromise;
}

export function useSiteSettings() {
  const siteSettings = useState<SiteSettings | null>(SITE_STATE_KEYS.settings, () => null);
  const buildHash = useState<string | null>(SITE_STATE_KEYS.buildHash, () => null);
  const miniQrEnabled = useState<boolean>(SITE_STATE_KEYS.miniQrEnabled, () => false);
  return {
    siteSettings: computed(() => siteSettings.value),
    // 站点根地址（不带末尾斜杠）：后台设置优先，为空时回落 site.config.ts。
    // 读的是 SSR 预取进 useState 的那份，不会额外查库。
    siteUrl: computed(() => (siteSettings.value?.siteUrl || siteConfig.site.url).replace(/\/+$/, "")),
    buildHash: readonly(buildHash),
    miniQrEnabled: readonly(miniQrEnabled),
    isLoadingSettings: readonly(isLoadingSettings),
    errorSettings: readonly(errorSettings),
    fetchSiteSettings,
  };
}
