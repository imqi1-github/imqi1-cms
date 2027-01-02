<script setup lang="ts">
import { computed, ref } from "vue";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";

import { parseCodeFenceInfo } from "~/utils/markdownWidgets";

const props = defineProps(nodeViewProps);

const editing = ref(false);
const fence = computed<string>({
  get: () => (props.node.attrs.language as string | null) ?? "",
  set: val => {
    props.updateAttributes({ language: val.trim() || null });
  },
});
const info = computed(() => parseCodeFenceInfo(fence.value));
</script>

<template>
  <NodeViewWrapper as="pre" class="code-block-nodeview">
    <div class="flex items-center justify-end gap-2 text-xs" contenteditable="false" @mousedown.stop>
      <span v-if="info.fileName && !editing" class="mr-auto truncate" :title="info.fileName">{{ info.fileName }}</span>
      <input
        :value="editing ? fence : info.language"
        class="lang-input"
        type="text"
        placeholder="语言"
        spellcheck="false"
        autocomplete="off"
        aria-label="代码语言和文件名"
        title="语言或语言+文件名，如 php+demo.php"
        @focus="editing = true"
        @blur="editing = false"
        @input="fence = ($event.target as HTMLInputElement).value"
        @keydown.stop
      />
    </div>
    <NodeViewContent as="code" />
  </NodeViewWrapper>
</template>

<style scoped>
.lang-input {
  width: 7em;
  max-width: 100%;
  padding: 0.1em 0.4em;
  font-size: 0.75rem;
  font-family: var(--font-mono, ui-monospace, monospace);
  color: rgb(107 114 128);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  text-align: right;
  outline: none;
  opacity: 0.7;
  transition: opacity 0.15s;
}
.lang-input:hover {
  opacity: 1;
  background: rgb(255 255 255 / 0.7);
}
.lang-input:focus {
  width: 100%;
  opacity: 1;
  color: rgb(37 99 235);
  background: rgb(255 255 255 / 0.95);
  border-color: rgb(37 99 235);
}
:global(.dark .lang-input:hover) {
  background: rgb(0 0 0 / 0.4);
}
:global(.dark .lang-input:focus) {
  color: rgb(96 165 250);
  background: rgb(0 0 0 / 0.6);
  border-color: rgb(96 165 250);
}
</style>
