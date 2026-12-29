<script setup lang="ts">
/**
 * 叙事长页的章节壳：眉标 + 大标题 + 描述 + 内容槽。
 *
 * 章节不再编号 —— 长页靠眉标与标题区分即可，数字反而把注意力从内容上带走。
 */
withDefaults(
  defineProps<{
    /** 眉标（蓝色小字） */
    eyebrow?: string;
    title: string;
    desc?: string;
    /** 锚点 id（供深链跳转） */
    anchor?: string;
    /** false=章节壳不做整体渐入，仅章节头渐入；内容槽由内部各自渐入（分类章节逐项揭示用） */
    reveal?: boolean;
  }>(),
  { reveal: true },
);
</script>

<template>
  <section :id="anchor" v-scroll-reveal="{ disabled: !reveal }" class="relative mx-auto w-full max-w-6xl px-5 py-20 md:py-28">
    <header v-scroll-reveal="{ disabled: reveal }" class="mb-6 md:mb-8">
      <p
        v-if="eyebrow"
        class="flex items-center gap-2 text-[0.7rem] font-medium uppercase tracking-[0.28em] text-blue-600 dark:text-blue-400"
      >
        <span class="pixel-blocks" aria-hidden="true"><i /><i /><i /></span>
        {{ eyebrow }}
      </p>
      <h2 class="mt-2 text-3xl font-black tracking-tight text-slate-900 md:text-[2.6rem] md:leading-tight dark:text-white">
        {{ title }}
      </h2>
      <p v-if="desc" class="mt-4 max-w-2xl leading-relaxed text-balance text-slate-600 dark:text-slate-400">
        {{ desc }}
      </p>
    </header>
    <slot />
  </section>
</template>
