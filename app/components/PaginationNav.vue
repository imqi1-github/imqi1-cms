<script setup lang="ts">
import type { PaginationNavProps } from "~/types/components/pagination";

const props = withDefaults(defineProps<PaginationNavProps>(), {
  ariaLabel: "分页",
  maxVisible: 5,
});

const emit = defineEmits<{
  (e: "change", page: number): void;
}>();

const visiblePages = computed(() => {
  const total = props.totalPages;
  const half = Math.floor(props.maxVisible / 2);
  const start = Math.max(1, Math.min(props.page - half, total - props.maxVisible + 1));
  const end = Math.min(total, start + props.maxVisible - 1);
  const pages: number[] = [];
  for (let i = start; i <= end; i++) pages.push(i);
  return pages;
});

function go(target: number) {
  const next = Math.min(props.totalPages, Math.max(1, target));
  if (next === props.page) return;
  emit("change", next);
}
</script>

<template>
  <nav v-if="totalPages > 1" :aria-label="ariaLabel" class="flex flex-wrap items-center justify-center gap-1.5">
    <button
      type="button"
      aria-label="上一页"
      :disabled="page <= 1"
      data-glow="pill"
      class="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:text-slate-300 dark:hover:bg-slate-800"
      @click="go(page - 1)"
    >
      <Icon name="ri:arrow-left-s-line" class="size-4" aria-hidden="true" />
    </button>
    <button
      v-for="p in visiblePages"
      :key="p"
      type="button"
      :aria-current="p === page ? 'page' : undefined"
      :data-glow="p === page ? 'solid-pill' : 'pill'"
      :class="[
        'inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-sm transition-colors',
        p === page
          ? 'bg-blue-600 font-semibold text-white'
          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
      ]"
      @click="go(p)"
    >
      {{ p }}
    </button>
    <button
      type="button"
      aria-label="下一页"
      :disabled="page >= totalPages"
      data-glow="pill"
      class="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:text-slate-300 dark:hover:bg-slate-800"
      @click="go(page + 1)"
    >
      <Icon name="ri:arrow-right-s-line" class="size-4" aria-hidden="true" />
    </button>
    <span class="ml-1 hidden text-xs text-slate-500 dark:text-slate-400 sm:inline"> 第 {{ page }} / {{ totalPages }} 页 </span>
  </nav>
</template>
