<script setup lang="ts">
import type { PixelSpinnerProps } from "~/types/components/pixel-spinner";

withDefaults(defineProps<PixelSpinnerProps>(), {
  cell: 4,
  tone: "brand",
});
</script>

<template>
  <span class="pixel-spinner" :class="`pixel-spinner--${tone}`" :style="{ '--px': `${cell}px` }" aria-hidden="true">
    <i /><i /><i /><i />
  </span>
</template>
