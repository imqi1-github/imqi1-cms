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

<style scoped>
.pixel-spinner {
  display: inline-grid;
  grid-template-columns: repeat(2, var(--px, 4px));
  gap: calc(var(--px, 4px) / 2);
  color: var(--pixel-blue);
  line-height: 0;
  vertical-align: middle;
}

.pixel-spinner--white {
  color: #fff;
}

.pixel-spinner--inherit {
  color: inherit;
}

.pixel-spinner i {
  display: block;
  width: var(--px, 4px);
  height: var(--px, 4px);
  background: currentColor;
  opacity: 0.25;
  animation: pixel-spinner-step 0.8s steps(1, end) infinite;
}

/* 依次点亮 TL → TR → BR → BL */
.pixel-spinner i:nth-child(2) {
  animation-delay: -0.6s;
}

.pixel-spinner i:nth-child(3) {
  animation-delay: -0.2s;
}

.pixel-spinner i:nth-child(4) {
  animation-delay: -0.4s;
}

@keyframes pixel-spinner-step {
  0%,
  24% {
    opacity: 1;
  }

  25%,
  100% {
    opacity: 0.25;
  }
}
</style>
