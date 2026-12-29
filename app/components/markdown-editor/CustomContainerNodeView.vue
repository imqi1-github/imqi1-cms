<script setup lang="ts">
/**
 * CustomContainer 节点的可视化 NodeView。
 *
 * 不可编辑（contenteditable=false）的原子块：按容器类型渲染成与正文一致/风格类似的预览，
 * 不再加「容器名称」外框（作者看组件样式即可识别）。文本类容器（折叠框/提示框）在富文本
 * 模式下可直接内联编辑；其余 URL/参数类容器 hover 出「编辑源码/删除」浮层。raw 是唯一事实
 * 来源，任何改动都经 updateAttributes 重写 raw。
 */
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";

import { CONTAINER_META, UNKNOWN_CONTAINER_META, deriveCalloutVariant } from "./containerMeta";

import { deriveContainerType } from "~/utils/markdownSplit";
import { parseImageLine } from "~/utils/markdownWidgets";
import type { ContainerMeta, CalloutVariant } from "~/types/markdown-editor";

const props = defineProps(nodeViewProps);

// —— 容器元信息与原始文本 ——
const raw = computed(() => (props.node.attrs.raw as string) ?? "");
const containerType = computed(() => deriveContainerType(raw.value));

const meta = computed<ContainerMeta>(() => {
  const type = deriveContainerType(raw.value);
  if (!type) return UNKNOWN_CONTAINER_META;
  // type 来自正则捕获，可能是 CONTAINER_META 里没有的任意标识符（用户手改坏的语法），
  // 显式按可能为 undefined 取，未知类型一律回退兜底展示，避免 meta.icon 抛 TypeError。
  return (CONTAINER_META as Record<string, ContainerMeta | undefined>)[type] ?? UNKNOWN_CONTAINER_META;
});

// —— 通用文本切分：首行 `:::type params` 的参数串 + 中间正文（去掉首行与末行 `:::`）——
const firstLine = computed(() => raw.value.split("\n")[0] ?? "");
const params = computed(() =>
  firstLine.value
    .replace(/^:::\w+\s*/, "")
    .replace(/\s*:::\s*$/, "")
    .trim(),
);
const innerBody = computed(() => raw.value.split("\n").slice(1, -1).join("\n").trim());

// —— 重新组装原始 ::: 容器（编辑字段回写用）——
function buildRaw(type: string, paramsText: string, body: string): string {
  return `:::${type}${paramsText ? ` ${paramsText}` : ""}\n${body}\n:::`;
}

// —— 各容器类型的解析 ——
const calloutVariant = computed<CalloutVariant | null>(() => deriveCalloutVariant(raw.value));
const calloutPreviewClass = computed(() => {
  switch (calloutVariant.value) {
    case "success":
      return "bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-900 dark:text-green-100";
    case "warning":
      return "bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800 text-yellow-900 dark:text-yellow-100";
    case "error":
      return "bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100";
    case "info":
      return "bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-100";
    default:
      return "bg-muted/40 border-border text-foreground";
  }
});
const calloutIcon = computed(() => {
  switch (calloutVariant.value) {
    case "success":
      return "lucide:circle-check";
    case "warning":
      return "lucide:triangle-alert";
    case "error":
      return "lucide:circle-x";
    default:
      return "lucide:info";
  }
});

// 折叠框：标题 + 正文内联可编辑（富文本模式直接改，不暴露 ::: 源码）
const detailsSummary = computed<string>({
  get: () => params.value,
  set: val => props.updateAttributes({ raw: buildRaw("details", val.trim(), innerBody.value) }),
});
const detailsContent = computed<string>({
  get: () => innerBody.value,
  set: val => props.updateAttributes({ raw: buildRaw("details", detailsSummary.value, val) }),
});
// 提示框：正文内联可编辑，变体（success/warning/...）由「编辑源码」改
const calloutContent = computed<string>({
  get: () => innerBody.value,
  set: val => props.updateAttributes({ raw: buildRaw("callout", calloutVariant.value ?? "info", val) }),
});
const isInlineEditable = computed(() => containerType.value === "details" || containerType.value === "callout");

const videoUrl = computed(() => params.value);

const livePhoto = computed(() => parseImageLine(params.value));

const cardParts = computed(() => params.value.split("|").map(p => p.trim()));
const simpleCardParts = computed(() => params.value.split("|").map(p => p.trim()));

const swiperSlides = computed(() =>
  raw.value
    .split("\n")
    .slice(1, -1)
    .map(l => parseImageLine(l))
    .filter(s => s.src),
);
const waterfallImages = computed(() =>
  raw.value
    .split("\n")
    .slice(1, -1)
    .map(l => parseImageLine(l))
    .filter(s => s.src),
);

const repoUrl = computed(() => params.value);
const repoIsGitee = computed(() => /gitee\.com/i.test(repoUrl.value));
const repoName = computed(() => {
  const m = repoUrl.value.match(/(?:github|gitee)\.com\/([^/\s]+)\/([^/\s]+)/);
  return m ? `${m[1]}/${m[2]!.replace(/\.git$/, "")}` : repoUrl.value;
});

const musicParts = computed(() => params.value.split(/\s+/).filter(Boolean));
const musicLabel = computed(() => {
  if (musicParts.value[0] === "auto") return "音乐播放器";
  return musicParts.value[0] === "song" ? "单曲" : "歌单";
});
const musicDesc = computed(() => {
  if (musicParts.value[0] === "auto") return musicParts.value.slice(1).join(" ") || "自动识别";
  const server = musicParts.value[1] ?? "";
  const id = musicParts.value[2] ?? "";
  return `${server}${id ? ` · ${id}` : ""}`.trim() || "音乐";
});

/** 图片加载失败（如模板里的 example.com 占位）时隐藏 <img>，露出底色占位框。 */
function hideImg(e: Event) {
  (e.target as HTMLImageElement).style.display = "none";
}

// 文本类容器（折叠框/提示框）的内容 textarea：自动撑高到内容高度，短文本不显多余空行、长文本不滚动
const detailsContentRef = ref<HTMLTextAreaElement | null>(null);
const calloutContentRef = ref<HTMLTextAreaElement | null>(null);

function resizeTextarea(ta: HTMLTextAreaElement | null | undefined) {
  if (!ta) return;
  ta.style.height = "auto";
  ta.style.height = `${ta.scrollHeight}px`;
}

function onTextareaInput(e: Event) {
  resizeTextarea(e.target as HTMLTextAreaElement);
}

onMounted(() => {
  nextTick(() => {
    resizeTextarea(detailsContentRef.value);
    resizeTextarea(calloutContentRef.value);
  });
});

// —— 编辑源码弹窗（URL/参数类容器与改 callout 变体用）——
const dialogOpen = ref(false);
const editingRaw = ref("");

// reka Dialog 关闭时会把焦点恢复到 .ProseMirror 内的元素，浏览器随即将编辑区滚到该焦点
// （光标在文档顶部）→ 关闭后编辑区跳到顶部，看着晕。打开时记下滚动位置，关闭后用 rAF 还原原位。
const savedScrollTop = ref(0);

function editorScrollEl(): HTMLElement | null {
  return props.editor.view.dom.closest<HTMLElement>(".overflow-auto");
}

function openEditor() {
  editingRaw.value = props.node.attrs.raw as string;
  savedScrollTop.value = editorScrollEl()?.scrollTop ?? 0;
  dialogOpen.value = true;
}

watch(dialogOpen, open => {
  if (open) return;
  requestAnimationFrame(() => {
    const el = editorScrollEl();
    if (el) el.scrollTop = savedScrollTop.value;
  });
});

function saveEdit() {
  const next = editingRaw.value;
  props.updateAttributes({ raw: next });
  dialogOpen.value = false;
}
</script>

<template>
  <NodeViewWrapper as="div" class="my-3 not-prose">
    <div class="group relative" :class="selected ? 'rounded-lg border border-foreground' : 'border border-transparent'">
      <!-- 折叠区块：标题 + 正文内联可编辑 -->
      <div v-if="containerType === 'details'" class="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
        <div class="flex items-center gap-2 bg-slate-50 px-3 py-1.5 dark:bg-slate-800">
          <span class="text-[10px] text-slate-500 dark:text-slate-400">▼</span>
          <input
            v-model="detailsSummary"
            type="text"
            placeholder="折叠标题"
            class="w-full bg-transparent text-base font-medium text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
            @mousedown.stop
            @keydown.stop
          />
        </div>
        <textarea
          ref="detailsContentRef"
          v-model="detailsContent"
          rows="1"
          placeholder="折叠内容"
          class="w-full resize-none overflow-hidden border-t border-slate-200 bg-white px-3 pt-2 pb-1 text-base leading-[1.8] text-slate-600 outline-none placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
          @input="onTextareaInput"
          @mousedown.stop
          @keydown.stop
        />
      </div>

      <!-- 提示框：正文内联可编辑，变体由颜色/图标体现 -->
      <div v-else-if="containerType === 'callout'" class="flex items-start gap-2 rounded-lg border p-3" :class="calloutPreviewClass">
        <Icon :name="calloutIcon" class="mt-1.5 size-4 shrink-0 opacity-70" />
        <textarea
          ref="calloutContentRef"
          v-model="calloutContent"
          rows="1"
          placeholder="提示内容"
          class="w-full resize-none overflow-hidden bg-transparent text-base leading-[1.8] outline-none placeholder:opacity-50"
          @input="onTextareaInput"
          @mousedown.stop
          @keydown.stop
        />
      </div>

      <!-- 视频 -->
      <div
        v-else-if="containerType === 'video'"
        class="mx-auto flex aspect-video max-w-md flex-col items-center justify-center gap-2 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800"
      >
        <Icon name="lucide:play" class="size-8 text-slate-400" />
        <span class="max-w-[90%] truncate text-sm text-slate-500 dark:text-slate-400">{{ videoUrl || "视频" }}</span>
      </div>

      <!-- 实况照片 -->
      <div v-else-if="containerType === 'live-photo'" class="mx-auto max-w-md overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
        <div class="relative flex aspect-4/3 items-center justify-center">
          <Icon name="lucide:aperture" class="absolute size-6 text-slate-400" />
          <img
            v-if="livePhoto.src"
            :src="livePhoto.src"
            :alt="livePhoto.caption"
            loading="lazy"
            referrerpolicy="no-referrer"
            class="cc-fill-img relative size-full object-contain"
            @error="hideImg"
          />
        </div>
        <div
          v-if="livePhoto.caption"
          class="border-t border-slate-200 px-3 py-1.5 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400"
        >
          {{ livePhoto.caption }}
        </div>
      </div>

      <!-- 链接卡片 -->
      <div
        v-else-if="containerType === 'card'"
        class="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
      >
        <div class="flex min-w-0">
          <div v-if="cardParts[3]" class="w-24 shrink-0 self-stretch overflow-hidden bg-slate-100 dark:bg-slate-900">
            <img
              :src="cardParts[3]"
              loading="lazy"
              referrerpolicy="no-referrer"
              class="cc-fill-img size-full object-cover"
              alt=""
              @error="hideImg"
            />
          </div>
          <div class="flex min-w-0 flex-1 flex-col justify-center p-4">
            <div class="line-clamp-2 text-base font-bold text-slate-900 dark:text-slate-100">
              {{ cardParts[1] || "标题" }}
            </div>
            <p v-if="cardParts[2]" class="mt-1 line-clamp-2 text-sm text-slate-600 dark:text-slate-400">
              {{ cardParts[2] }}
            </p>
            <div class="mt-2 truncate text-xs text-slate-500 dark:text-slate-500">{{ cardParts[0] || "" }}</div>
          </div>
        </div>
      </div>

      <!-- 外链卡片 -->
      <div
        v-else-if="containerType === 'simple-card'"
        class="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
      >
        <div class="flex items-center justify-between gap-3 px-4 py-2.5">
          <span class="min-w-0 flex-1 truncate text-base font-semibold text-slate-900 dark:text-slate-100">{{
            simpleCardParts[1] || "链接标题"
          }}</span>
          <span class="min-w-0 flex-1 truncate text-right text-sm text-slate-400 dark:text-slate-500">{{ simpleCardParts[0] || "" }}</span>
        </div>
      </div>

      <!-- 轮播图 -->
      <div
        v-else-if="containerType === 'swiper'"
        class="overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
      >
        <div class="flex gap-2 overflow-x-auto p-2">
          <div
            v-for="(slide, i) in swiperSlides.slice(0, 6)"
            :key="i"
            class="h-40 w-72 shrink-0 overflow-hidden rounded bg-slate-200 dark:bg-slate-700"
          >
            <img
              :src="slide.src"
              loading="lazy"
              referrerpolicy="no-referrer"
              class="cc-fill-img size-full object-cover"
              alt=""
              @error="hideImg"
            />
          </div>
        </div>
      </div>

      <!-- 瀑布流 -->
      <div v-else-if="containerType === 'waterfall'" class="overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
        <div class="columns-3 gap-1.5 p-1.5">
          <div
            v-for="(img, i) in waterfallImages.slice(0, 6)"
            :key="i"
            class="mb-1.5 break-inside-avoid overflow-hidden rounded bg-slate-200 dark:bg-slate-700"
          >
            <img :src="img.src" loading="lazy" referrerpolicy="no-referrer" class="block h-auto w-full" alt="" @error="hideImg" />
          </div>
        </div>
      </div>

      <!-- 仓库卡片 -->
      <div
        v-else-if="containerType === 'repo'"
        class="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
      >
        <div class="flex items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-900/50">
          <svg
            v-if="!repoIsGitee"
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="currentColor"
            class="size-4 text-slate-600 dark:text-slate-400"
          >
            <path
              d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"
            />
          </svg>
          <svg
            v-else
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="currentColor"
            class="size-4 text-red-600 dark:text-red-400"
          >
            <path
              d="M11.984 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.016 0zm6.09 5.333c.328 0 .593.266.592.593v1.482a.594.594 0 0 1-.593.592H9.777c-.982 0-1.778.796-1.778 1.778v5.63c0 .327.266.592.593.592h5.63c.982 0 1.778-.796 1.778-1.778v-.296a.593.593 0 0 0-.592-.593h-4.037a.594.594 0 0 1-.592-.593v-1.482a.593.593 0 0 1 .593-.592h6.815c.327 0 .593.265.593.592v3.408a4 4 0 0 1-4 4H5.926a.593.593 0 0 1-.593-.593V9.778a4.444 4.444 0 0 1 4.445-4.444h8.296Z"
            />
          </svg>
          <span class="text-sm font-medium text-slate-600 dark:text-slate-400">{{ repoIsGitee ? "Gitee" : "GitHub" }}</span>
        </div>
        <div class="truncate px-3 py-2 text-base font-medium text-slate-900 dark:text-slate-100">{{ repoName }}</div>
      </div>

      <!-- 音乐播放器 -->
      <div
        v-else-if="containerType === 'music'"
        class="flex items-center gap-3 overflow-hidden rounded-lg border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-800"
      >
        <div class="flex size-10 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-700">
          <Icon name="lucide:disc-3" class="size-5 text-slate-500 dark:text-slate-400" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="text-base font-medium text-slate-900 dark:text-slate-100">{{ musicLabel }}</div>
          <div class="truncate text-sm text-slate-500 dark:text-slate-400">{{ musicDesc }}</div>
        </div>
      </div>

      <!-- 未知容器兜底：显示原始来源 -->
      <div v-else class="rounded-lg border border-slate-200 bg-muted/40 px-3 py-2 dark:border-slate-700">
        <code class="block truncate font-mono text-xs text-muted-foreground">{{ firstLine }}</code>
      </div>

      <!-- hover 操作浮层：编辑源码（URL/参数类与改 callout 变体）+ 删除 -->
      <div
        class="container-actions pointer-events-none absolute right-1.5 top-1.5 flex gap-0.5 rounded-md border bg-background/90 p-0.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100"
      >
        <AdminUiButton v-if="!isInlineEditable" variant="ghost" size="icon" class="size-6" title="编辑源码" @click.stop="openEditor">
          <Icon name="lucide:pencil" class="size-3" />
        </AdminUiButton>
        <AdminUiButton variant="ghost" size="icon" class="size-6" title="删除" @click.stop="deleteNode">
          <Icon name="lucide:trash-2" class="size-3" />
        </AdminUiButton>
      </div>
    </div>

    <!-- 编辑源码弹窗 -->
    <Dialog v-model:open="dialogOpen">
      <DialogContent class="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle class="flex items-center gap-2">
            <Icon :name="meta.icon" class="size-4" />
            <span>编辑 {{ meta.label }} 源码</span>
          </DialogTitle>
          <DialogDescription> 直接修改原始 <code class="font-mono">:::</code> 容器语法，保存后原样写入文章。 </DialogDescription>
        </DialogHeader>

        <Textarea v-model="editingRaw" class="min-h-45 font-mono text-xs" spellcheck="false" />

        <DialogFooter>
          <AdminUiButton variant="outline" @click="dialogOpen = false">取消</AdminUiButton>
          <AdminUiButton @click="saveEdit">保存</AdminUiButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </NodeViewWrapper>
</template>

<style>
/* JetBrains Mono 的程序连字（calt）会把 "::" / "//" 渲染成单个字形，
   在容器源码对话框里看着像"冒号变少/双斜杠变单斜杠"（数据其实完整）。
   容器源码是 markdown 语法字面量，必须按字面显示 → 禁用连字。
   （shadcn Textarea 组件自带 scope，故此处用全局选择器才能命中 teleport 后的对话框 textarea。） */
[role="dialog"] textarea {
  font-variant-ligatures: none !important;
  font-feature-settings:
    "liga" 0,
    "calt" 0,
    "clig" 0,
    "dlig" 0 !important;
}
</style>

<style scoped>
/* hover 操作浮层的按钮：shadcn Button size="icon" 自带 size-9（36px）会把传入的 size-6 顶掉，
   浮层随之 40px 高，在提示框/折叠框等矮容器里溢出；这里用更高特异性压回 24px，让浮层收敛 */
.container-actions :deep(button) {
  width: 1.5rem;
  height: 1.5rem;
}

/* .markdown-editor .ProseMirror img 会给所有编辑器图片设 height:auto（按自然比例），
   会覆盖 size-full 的 height:100%；对容器预览里需撑满的图片（实况照片/卡片缩略图/轮播）强制 100% */
.cc-fill-img {
  height: 100% !important;
}
</style>
