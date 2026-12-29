<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

/**
 * 悬浮滚动条：根滚动条不占宽度（原生根滚动条已在 main.css 隐藏），
 * 改为覆盖在视口右侧的自绘细条——滚动/悬停时显现，静止后淡出。
 *
 * 拖拽 thumb、点击轨道均可滚动；内容不足一屏时自动隐藏。
 */
const mounted = ref(false);
const visible = ref(false);
const scrollable = ref(false);
const thumbTop = ref(0);
const thumbHeight = ref(0);
const dragging = ref(false);
const hovering = ref(false);

const TRACK_PADDING = 6;
const MIN_THUMB = 32;
const HIDE_DELAY = 1100;

let hideTimer: ReturnType<typeof setTimeout> | null = null;
let trackHeight = 0;
let dragStartY = 0;
let dragStartScroll = 0;
let observer: ResizeObserver | null = null;

const thumbStyle = computed(() => ({
  top: `${thumbTop.value}px`,
  height: `${thumbHeight.value}px`,
  opacity: dragging.value || hovering.value || visible.value ? 1 : 0,
}));

function clearHideTimer() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

function scheduleHide() {
  clearHideTimer();
  if (dragging.value || hovering.value) return;
  hideTimer = setTimeout(() => {
    if (!dragging.value && !hovering.value) visible.value = false;
  }, HIDE_DELAY);
}

function update() {
  const doc = document.documentElement;
  const viewport = window.innerHeight;
  const content = doc.scrollHeight;
  trackHeight = Math.max(0, viewport - TRACK_PADDING * 2);
  scrollable.value = content > viewport + 1 && trackHeight > 0;
  if (!scrollable.value) {
    visible.value = false;
    return;
  }
  const ratio = viewport / content;
  const height = Math.max(MIN_THUMB, Math.round(trackHeight * ratio));
  const maxScroll = content - viewport;
  const maxTop = trackHeight - height;
  const top = maxScroll > 0 ? Math.min(maxTop, Math.max(0, Math.round((window.scrollY / maxScroll) * maxTop))) : 0;
  thumbHeight.value = Math.min(trackHeight, height);
  thumbTop.value = top;
}

function onScroll() {
  update();
  if (!scrollable.value) return;
  visible.value = true;
  scheduleHide();
}

function onPointerMove(event: PointerEvent) {
  if (!dragging.value) return;
  const doc = document.documentElement;
  const maxTop = trackHeight - thumbHeight.value;
  if (maxTop <= 0) return;
  const maxScroll = doc.scrollHeight - window.innerHeight;
  const next = dragStartScroll + ((event.clientY - dragStartY) / maxTop) * maxScroll;
  window.scrollTo({ top: Math.max(0, Math.min(maxScroll, next)) });
}

function onPointerUp() {
  dragging.value = false;
  window.removeEventListener("pointermove", onPointerMove);
  window.removeEventListener("pointerup", onPointerUp);
  window.removeEventListener("pointercancel", onPointerUp);
  scheduleHide();
}

function onThumbPointerDown(event: PointerEvent) {
  if (event.button !== 0) return;
  event.preventDefault();
  dragging.value = true;
  visible.value = true;
  dragStartY = event.clientY;
  dragStartScroll = window.scrollY;
  clearHideTimer();
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
}

/** 点击轨道空白处：按比例跳到该位置 */
function onTrackPointerDown(event: PointerEvent) {
  if (event.target !== event.currentTarget || event.button !== 0) return;
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const y = event.clientY - rect.top - TRACK_PADDING;
  const ratio = Math.max(0, Math.min(1, y / Math.max(1, trackHeight - thumbHeight.value)));
  const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
  window.scrollTo({ top: ratio * scrollableHeight });
}

function onEnter() {
  hovering.value = true;
  clearHideTimer();
  if (scrollable.value) visible.value = true;
}

function onLeave() {
  hovering.value = false;
  scheduleHide();
}

onMounted(() => {
  mounted.value = true;
  update();
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", update, { passive: true });
  observer = new ResizeObserver(update);
  observer.observe(document.documentElement);
  if (document.body) observer.observe(document.body);
});

onBeforeUnmount(() => {
  clearHideTimer();
  window.removeEventListener("scroll", onScroll);
  window.removeEventListener("resize", update);
  window.removeEventListener("pointermove", onPointerMove);
  window.removeEventListener("pointerup", onPointerUp);
  window.removeEventListener("pointercancel", onPointerUp);
  observer?.disconnect();
});
</script>

<template>
  <div
    v-if="mounted && scrollable"
    class="overlay-scrollbar"
    :class="{ 'is-dragging': dragging }"
    aria-hidden="true"
    @pointerenter="onEnter"
    @pointerleave="onLeave"
    @pointerdown="onTrackPointerDown"
  >
    <span class="overlay-scrollbar__thumb" :style="thumbStyle" @pointerdown="onThumbPointerDown" />
  </div>
</template>

<style scoped>
.overlay-scrollbar {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 9990;
  width: 12px;
  touch-action: none;
}

/* 灯箱 / 首次加载锁滚时隐藏 */
:global(html.with-lightbox .overlay-scrollbar),
:global(html.site-loader-active .overlay-scrollbar) {
  display: none;
}

.overlay-scrollbar__thumb {
  position: absolute;
  right: 3px;
  width: 6px;
  border-radius: 9999px;
  background: rgb(148 163 184 / 0.55);
  transition:
    opacity 0.35s ease,
    background-color 0.2s ease,
    width 0.2s ease;
  cursor: grab;
}

.overlay-scrollbar:hover .overlay-scrollbar__thumb,
.overlay-scrollbar.is-dragging .overlay-scrollbar__thumb {
  background: rgb(100 116 139 / 0.7);
}

.dark .overlay-scrollbar__thumb {
  background: rgb(148 163 184 / 0.45);
}

.dark .overlay-scrollbar:hover .overlay-scrollbar__thumb,
.dark .overlay-scrollbar.is-dragging .overlay-scrollbar__thumb {
  background: rgb(203 213 225 / 0.65);
}

.overlay-scrollbar.is-dragging .overlay-scrollbar__thumb {
  cursor: grabbing;
}

@media (prefers-reduced-motion: reduce) {
  .overlay-scrollbar__thumb {
    transition: none;
  }
}
</style>
