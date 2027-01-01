<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from "vue";

import type { SubscribeCoverProps } from "~/types/components/subscribe-cover";

const props = withDefaults(defineProps<SubscribeCoverProps>(), {
  cover: null,
  href: null,
  glow: false,
  showErrorText: false,
});

// 封面加载失败：先换 no-referrer 重试一次（不少图床只拦外站 referer，不拦空 referer），仍失败则展示标题首字兜底
const retried = ref(false);
const error = ref<string | null>(null);
const imgEl = useTemplateRef<HTMLImageElement>("imgEl");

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

function handleError() {
  if (!props.cover) return;
  if (!retried.value) {
    retried.value = true;
    return;
  }
  error.value = describeCoverError(props.cover);
}

// SSR 渲染的 <img> 若在水合前就加载失败，error 事件没人接；挂载后补查一次
onMounted(() => {
  const img = imgEl.value;
  if (img && img.complete && img.naturalWidth === 0) handleError();
});
</script>

<template>
  <div v-if="cover" class="hidden w-28 shrink-0 flex-col self-center sm:flex">
    <component
      :is="href ? 'a' : 'div'"
      :href="href || undefined"
      :target="href ? '_blank' : undefined"
      :rel="href ? 'noopener noreferrer' : undefined"
      :data-glow="glow ? '' : undefined"
      :data-glow-image="glow ? '' : undefined"
      class="group/cover flex h-18 w-28 items-center justify-center overflow-hidden rounded-[15px] border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-700"
      :title="error ? `封面加载失败：${error}` : title"
    >
      <span v-if="error" class="text-xl leading-none font-bold text-slate-400 dark:text-slate-500">
        {{ title.trim().charAt(0) || "?" }}
      </span>
      <img
        v-else
        ref="imgEl"
        :key="retried ? 'retry' : 'first'"
        :src="cover"
        :alt="title"
        :referrerpolicy="retried ? 'no-referrer' : undefined"
        loading="lazy"
        decoding="async"
        class="h-18 w-28 object-cover transition-transform duration-300 group-hover/cover:scale-[1.03]"
        @error="handleError"
      />
    </component>
    <span
      v-if="showErrorText && error"
      class="mt-1 truncate text-[10px] leading-tight text-red-500 dark:text-red-400"
      :title="`封面加载失败：${error}`"
    >
      封面加载失败：{{ error }}
    </span>
  </div>
</template>
