<script setup lang="ts">
import { cn } from "@/lib/utils";
import { findRichInputHandle } from "~/composables/useRichInputRegistry";
import type { RichInputHandle } from "~/types/composables/rich-input";
import type { MenuType } from "~/types/components/context-menu";

const router = useRouter();
const { notify } = useFrontNotification();

// 菜单状态
const visible = ref(false);
const x = ref(0);
const y = ref(0);
const menuType = ref<MenuType>("default");
const selectedText = ref("");
const linkTarget = ref<HTMLAnchorElement | null>(null);
const inputTarget = ref<HTMLInputElement | HTMLTextAreaElement | null>(null);
const imageTarget = ref<HTMLImageElement | null>(null);
const menuRef = ref<HTMLElement | null>(null);
const isCommentArea = ref(false); // 是否在评论区
// editable（contenteditable EmojiRichInput）分支：实例句柄 + 打开菜单时读一次的 disabled 态
const editableHandle = ref<RichInputHandle | null>(null);
const editableCanUndo = ref(false);
const editableCanRedo = ref(false);
const editableHasSelection = ref(false);

// 关闭菜单
const closeMenu = () => {
  visible.value = false;
};

// 判断是否为链接
const isBrowsableLink = (str: string): boolean => {
  try {
    const url = new URL(str);
    return ["http:", "https:"].includes(url.protocol);
  } catch {
    const tlds = ["com", "net", "org", "io", "cn", "xyz", "top", "site", "info", "cc", "tv", "app", "dev", "me", "ai", "website"];
    const tldPattern = tlds.join("|");
    const regex = new RegExp(`^(?:[a-zA-Z0-9-]+\\.)+(?:${tldPattern})(?:/.*)?$`, "i");
    return regex.test(str);
  }
};

// 处理右键菜单
const handleContextMenu = (e: MouseEvent) => {
  // 只在PC端显示，移动端不显示
  if (window.innerWidth < 768) {
    return;
  }

  // 按住Ctrl键时不显示自定义菜单
  if (e.ctrlKey) {
    return;
  }

  e.preventDefault();

  // fixed 定位使用视口坐标，不需要加滚动距离
  const left = e.clientX;
  const top = e.clientY;

  // 判断菜单类型
  const selection = window.getSelection()?.toString().trim();
  const target = e.target as HTMLElement;

  // 检测是否在评论区
  const closestComment = target.closest('.comment-item, .comment-list, [class*="comment"]');
  isCommentArea.value = !!closestComment;

  // 使用 closest() 查找目标元素或其父元素
  const closestLink = target.closest("a");
  const closestInput = target.closest("input, textarea");
  const closestImage = target.closest("img");

  // contenteditable 富文本编辑器（enhanced 注册过的）：优先级最高，抢在 text/image/input 之前。
  // 右键编辑器时浏览器保持选区 → selection 非空，不加这道前置会被下面 selection 分支抢成 "text"。
  const richInput = findRichInputHandle(target);
  if (richInput) {
    menuType.value = "editable";
    editableHandle.value = richInput.handle;
    editableCanUndo.value = richInput.handle.canUndo();
    editableCanRedo.value = richInput.handle.canRedo();
    editableHasSelection.value = richInput.handle.hasSelection();
    if (selection) selectedText.value = selection; // 选中时附搜索块复用 selectedText
  } else if (closestImage) {
    menuType.value = "image";
    imageTarget.value = closestImage as HTMLImageElement;
  } else if (selection && isBrowsableLink(selection)) {
    menuType.value = "link";
    selectedText.value = selection.startsWith("http") ? selection : "https://" + selection;
    linkTarget.value = document.createElement("a");
    linkTarget.value.setAttribute("href", selectedText.value);
    linkTarget.value.textContent = selectedText.value;
  } else if (selection) {
    menuType.value = "text";
    selectedText.value = selection;
  } else if (closestLink) {
    // 检查是否点击了链接或链接内部的元素
    menuType.value = "link";
    linkTarget.value = closestLink as HTMLAnchorElement;
  } else if (closestInput) {
    // 检查是否点击了输入框或输入框内部的元素
    const inputElement = closestInput as HTMLInputElement | HTMLTextAreaElement;
    const hasSelection = inputElement.selectionStart !== inputElement.selectionEnd;

    if (hasSelection) {
      // 有选中文字，显示输入框菜单（会包含文本搜索功能）
      menuType.value = "input";
      selectedText.value = inputElement.value.slice(inputElement.selectionStart ?? 0, inputElement.selectionEnd ?? 0);
      inputTarget.value = inputElement;
    } else {
      // 没有选中文字，显示输入框菜单
      menuType.value = "input";
      inputTarget.value = inputElement;
    }
  } else {
    menuType.value = "default";
  }

  // 先设置初始位置和显示状态
  x.value = left;
  y.value = top;
  visible.value = true;

  // 然后调整位置（避免超出屏幕）
  nextTick(() => {
    if (!menuRef.value) {
      console.error("[ContextMenu] 菜单元素未找到");
      return;
    }

    const menuWidth = menuRef.value.offsetWidth;
    const menuHeight = menuRef.value.offsetHeight;
    const documentWidth = window.innerWidth;
    const documentHeight = window.innerHeight;

    if (documentWidth - 20 < left + menuWidth) {
      x.value = documentWidth - menuWidth - 60;
    }

    if (documentHeight - 20 < top + menuHeight) {
      y.value = documentHeight - menuHeight - 20;
    }
  });
};

// 菜单操作
const handleBack = () => {
  history.back();
  closeMenu();
};

const handleForward = () => {
  history.forward();
  closeMenu();
};

const handleRefresh = () => {
  location.reload();
  closeMenu();
};

const handleCopyLink = () => {
  navigator.clipboard.writeText(window.location.href);
  notify("复制本页链接成功", "success");
  closeMenu();
};

const handleBaiduSearch = () => {
  window.open(`https://www.baidu.com/s?wd=${encodeURIComponent(selectedText.value)}`, "_blank");
  closeMenu();
};

const handleBingSearch = () => {
  window.open(`https://www.bing.com/search?q=${encodeURIComponent(selectedText.value)}`, "_blank");
  closeMenu();
};

const handleGoogleSearch = () => {
  window.open(`https://www.google.com/search?q=${encodeURIComponent(selectedText.value)}`, "_blank");
  closeMenu();
};

// 站内搜索：跳 /search?q= 走 SPA（非新标签），配合 search.vue 顶层 await useFetch 正常渐入 + 搜索
const handleSiteSearch = () => {
  if (selectedText.value.trim()) {
    router.push({ path: "/search", query: { q: selectedText.value } });
  }
  closeMenu();
};

const handleCopyText = () => {
  navigator.clipboard.writeText(selectedText.value);
  notify("复制成功，在其他网站引用时请注明出处", "success");
  closeMenu();
};

const handleCopyLinkText = () => {
  if (linkTarget.value) {
    // 分离锚点(未入 DOM)innerText 恒为空，用 textContent；仅折叠空白，勿剥全部词间空格
    const text = linkTarget.value.textContent?.replace(/\s+/g, " ").trim() || "";
    navigator.clipboard.writeText(text);
    notify("复制链接文字成功", "success");
    closeMenu();
  }
};

const handleCopyLinkUrl = () => {
  if (linkTarget.value) {
    const link = linkTarget.value.getAttribute("href") || "";
    navigator.clipboard.writeText(link);
    notify("复制链接地址成功", "success");
    closeMenu();
  }
};

const handleOpenLink = () => {
  if (linkTarget.value) {
    const link = linkTarget.value.getAttribute("href");
    if (link) window.open(link, "_blank", "noopener,noreferrer");
    closeMenu();
  }
};

const handleCopyInput = () => {
  if (inputTarget.value) {
    const text = inputTarget.value.value;
    navigator.clipboard.writeText(text);
    notify("复制成功", "success");
    closeMenu();
  }
};

// 程序化改完 `.value` 后派发 input 事件，让受控(v-model)输入框同步到模型（否则下次渲染按旧模型回写）
const dispatchInputSync = () => {
  inputTarget.value?.dispatchEvent(new Event("input", { bubbles: true }));
};

const handlePasteInput = async () => {
  if (inputTarget.value) {
    try {
      const text = await navigator.clipboard.readText();
      // 按光标/选区插入而非恒追加到末尾
      inputTarget.value.setRangeText(text, inputTarget.value.selectionStart ?? 0, inputTarget.value.selectionEnd ?? 0, "end");
      dispatchInputSync();
      notify("粘贴成功", "success");
      closeMenu();
    } catch {
      notify("粘贴失败", "error");
    }
  }
};

// 回到顶部
const handleScrollToTop = () => {
  window.scrollTo({ top: 0, behavior: "smooth" });
  closeMenu();
};

// 全选
const handleSelectAll = () => {
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(document.body);
  selection?.removeAllRanges();
  selection?.addRange(range);
  closeMenu();
};

// 复制页面标题
const handleCopyTitle = () => {
  const title = document.title;
  navigator.clipboard.writeText(title);
  notify("复制页面标题成功", "success");
  closeMenu();
};

// 复制页面标题和链接
const handleCopyTitleAndLink = () => {
  const title = document.title;
  const url = window.location.href;
  navigator.clipboard.writeText(`${title} - ${url}`);
  notify("复制标题和链接成功", "success");
  closeMenu();
};

// 输入框剪切
const handleCutInput = () => {
  if (inputTarget.value) {
    const start = inputTarget.value.selectionStart ?? 0;
    const end = inputTarget.value.selectionEnd ?? 0;
    const text = inputTarget.value.value.slice(start, end);
    navigator.clipboard.writeText(text);
    inputTarget.value.value = inputTarget.value.value.slice(0, start) + inputTarget.value.value.slice(end);
    inputTarget.value.setSelectionRange(start, start);
    dispatchInputSync();
    notify("剪切成功", "success");
    closeMenu();
  }
};

// 输入框全选
const handleSelectAllInput = () => {
  if (inputTarget.value) {
    inputTarget.value.select();
    closeMenu();
  }
};

// 清空输入框
const handleClearInput = () => {
  if (inputTarget.value) {
    inputTarget.value.value = "";
    dispatchInputSync();
    notify("已清空", "success");
    closeMenu();
  }
};

// —— editable（contenteditable EmojiRichInput）右键菜单操作：转发到注册表里的实例句柄 ——
// copy/cut/paste 返回 Promise（走 clipboard API），用 void 标记不阻塞，closeMenu 同步关闭即可。
const handleEditableUndo = () => {
  editableHandle.value?.undo();
  closeMenu();
};
const handleEditableRedo = () => {
  editableHandle.value?.redo();
  closeMenu();
};
const handleEditableSelectAll = () => {
  editableHandle.value?.selectAll();
  closeMenu();
};
const handleEditableCopy = () => {
  void editableHandle.value?.copySelection();
  closeMenu();
};
const handleEditableCut = () => {
  void editableHandle.value?.cutSelection();
  closeMenu();
};
const handleEditablePaste = () => {
  void editableHandle.value?.pasteFromClipboard();
  closeMenu();
};

// editable 菜单项 class：disabled 时灰且不响应（pointer-events-none 让 hover/click 失效）
const editableItemClass = (disabled = false) =>
  cn(
    "px-4 py-2 text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2",
    disabled ? "opacity-40 pointer-events-none cursor-default" : "hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer",
  );

// 转换为大写
const handleToUpperCase = () => {
  if (inputTarget.value) {
    const start = inputTarget.value.selectionStart ?? 0;
    const end = inputTarget.value.selectionEnd ?? 0;
    const text = inputTarget.value.value.slice(start, end);
    if (text) {
      inputTarget.value.value = inputTarget.value.value.slice(0, start) + text.toUpperCase() + inputTarget.value.value.slice(end);
      inputTarget.value.setSelectionRange(start, end);
      dispatchInputSync();
      closeMenu();
    }
  }
};

// 转换为小写
const handleToLowerCase = () => {
  if (inputTarget.value) {
    const start = inputTarget.value.selectionStart ?? 0;
    const end = inputTarget.value.selectionEnd ?? 0;
    const text = inputTarget.value.value.slice(start, end);
    if (text) {
      inputTarget.value.value = inputTarget.value.value.slice(0, start) + text.toLowerCase() + inputTarget.value.value.slice(end);
      inputTarget.value.setSelectionRange(start, end);
      dispatchInputSync();
      closeMenu();
    }
  }
};

// 首字母大写
const handleCapitalize = () => {
  if (inputTarget.value) {
    const start = inputTarget.value.selectionStart ?? 0;
    const end = inputTarget.value.selectionEnd ?? 0;
    const text = inputTarget.value.value.slice(start, end);
    if (text) {
      const capitalized = text.charAt(0).toUpperCase() + text.slice(1);
      inputTarget.value.value = inputTarget.value.value.slice(0, start) + capitalized + inputTarget.value.value.slice(end);
      inputTarget.value.setSelectionRange(start, end);
      dispatchInputSync();
      closeMenu();
    }
  }
};

/**
 * 图片的真实地址：实况照片的 <img> 命中提取缓存时用的是 blob（灯箱里，以及缓存已热的页面），
 * 拿去「复制链接」会得到 `blob:...`（出了这个标签页就打不开）、拿去当文件名是裸 UUID。
 * 真实地址由 LivePhoto 下放在最外层 wrapper 的 data-lb-src 上。
 * 只用在「给人看/给人存」的地方；handleCopyImage 仍 fetch blob 本身，省一次网络往返。
 */
const realImageSrc = (img: HTMLImageElement) => img.closest("[data-lb-src]")?.getAttribute("data-lb-src") || img.src;

// 复制图片链接到剪贴板
const handleCopyImageLink = () => {
  if (imageTarget.value) {
    const src = realImageSrc(imageTarget.value);
    navigator.clipboard.writeText(src);
    notify("复制图片链接成功", "success");
    closeMenu();
  }
};

// 复制图片到剪贴板
const handleCopyImage = async () => {
  if (imageTarget.value) {
    const src = imageTarget.value.src;

    try {
      const response = await fetch(src);
      const blob = await response.blob();

      // 如果是 PNG/JPG 直接复制
      if (blob.type === "image/png" || blob.type === "image/jpeg") {
        await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
        notify("复制图片成功", "success");
      } else {
        // WebP 等不支持格式，用 Image + canvas 转成 PNG
        // 用 blobUrl 加载图片，避免跨域污染
        const blobUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.crossOrigin = "anonymous";

        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = blobUrl;
        });

        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0);

        const pngBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(b => {
            if (b) resolve(b);
            else reject(new Error("转码失败"));
          }, "image/png");
        });

        URL.revokeObjectURL(blobUrl);

        await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
        notify("复制图片成功", "success");
      }
    } catch {
      // 失败时降级复制图片地址
      try {
        await navigator.clipboard.writeText(src);
        notify("已复制图片地址", "info");
      } catch {
        notify("复制失败", "error");
      }
    }
    closeMenu();
  }
};

// 下载图片
const handleDownloadImage = async () => {
  if (imageTarget.value) {
    const src = imageTarget.value.src;
    // 文件名取真实地址：blob URL 的尾段是没有扩展名的裸 UUID
    const filename = realImageSrc(imageTarget.value).split("/").pop() || "image";

    try {
      // 尝试 fetch 获取 blob 后下载（不跳转）
      const response = await fetch(src);
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);

      notify("开始下载图片", "success");
    } catch {
      // 失败时 fallback 到新窗口打开
      window.open(src, "_blank", "noopener,noreferrer");
      notify("已打开图片，请右键保存", "info");
    }
    closeMenu();
  }
};

// 监听全局右键事件
onMounted(() => {
  document.addEventListener("contextmenu", handleContextMenu);
  document.addEventListener("click", closeMenu);
  document.addEventListener("scroll", closeMenu);
});

onUnmounted(() => {
  document.removeEventListener("contextmenu", handleContextMenu);
  document.removeEventListener("click", closeMenu);
  document.removeEventListener("scroll", closeMenu);
});
</script>

<template>
  <div
    v-if="visible"
    ref="menuRef"
    class="context-menu font-serif fixed z-10000 bg-white dark:bg-slate-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl py-1 min-w-40"
    :style="{ left: `${x}px`, top: `${y}px` }"
    @click.stop
  >
    <ul class="py-1">
      <!-- 常驻按钮：返回、前进、刷新、回到顶部 -->
      <li
        class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
        @click="handleBack"
      >
        <Icon name="ri:arrow-left-line" class="size-4" />
        <span>返回</span>
      </li>
      <li
        class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
        @click="handleForward"
      >
        <Icon name="ri:arrow-right-line" class="size-4" />
        <span>前进</span>
      </li>
      <li
        class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
        @click="handleRefresh"
      >
        <Icon name="ri:refresh-line" class="size-4" />
        <span>刷新</span>
      </li>
      <li
        class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
        @click="handleScrollToTop"
      >
        <Icon name="ri:arrow-up-line" class="size-4" />
        <span>回到顶部</span>
      </li>

      <!-- 默认菜单的其他选项 -->
      <template v-if="menuType === 'default'">
        <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleCopyLink"
        >
          <Icon name="ri:link" class="size-4" />
          <span>复制本页链接</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleCopyTitle"
        >
          <Icon name="ri:heading" class="size-4" />
          <span>复制页面标题</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleCopyTitleAndLink"
        >
          <Icon name="ri:file-text-line" class="size-4" />
          <span>复制标题和链接</span>
        </li>
      </template>

      <!-- 文本菜单选项 -->
      <template v-if="menuType === 'text'">
        <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleSiteSearch"
        >
          <Icon name="ri:search-line" class="size-4" />
          <span>站内搜索</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleBaiduSearch"
        >
          <Icon name="ri:baidu-fill" class="size-4" />
          <span>百度搜索</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleBingSearch"
        >
          <span class="uil--bing size-4" />
          <span>Bing搜索</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleGoogleSearch"
        >
          <Icon name="ri:google-fill" class="size-4" />
          <span>Google搜索</span>
        </li>
        <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleCopyText"
        >
          <Icon name="ri:file-copy-line" class="size-4" />
          <span>复制文本</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleSelectAll"
        >
          <Icon name="ri:checkbox-circle-line" class="size-4" />
          <span>全选</span>
        </li>
      </template>

      <!-- 链接菜单选项 -->
      <template v-if="menuType === 'link'">
        <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleCopyLinkText"
        >
          <Icon name="ri:file-text-line" class="size-4" />
          <span>复制链接文字</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleCopyLinkUrl"
        >
          <Icon name="ri:link" class="size-4" />
          <span>复制链接地址</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleOpenLink"
        >
          <Icon name="ri:external-link-line" class="size-4" />
          <span>访问链接</span>
        </li>
      </template>

      <!-- 图片菜单选项 -->
      <template v-if="menuType === 'image'">
        <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleCopyImageLink"
        >
          <Icon name="ri:link" class="size-4" />
          <span>复制图片链接</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleCopyImage"
        >
          <Icon name="ri:image-add-line" class="size-4" />
          <span>复制图片</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleDownloadImage"
        >
          <Icon name="ri:download-2-line" class="size-4" />
          <span>下载图片</span>
        </li>
      </template>

      <!-- 输入框菜单 -->
      <template v-if="menuType === 'input'">
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleSelectAllInput"
        >
          <Icon name="ri:checkbox-circle-line" class="size-4" />
          <span>全选</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleCopyInput"
        >
          <Icon name="ri:file-copy-line" class="size-4" />
          <span>复制</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleCutInput"
        >
          <Icon name="ri:scissors-cut-line" class="size-4" />
          <span>剪切</span>
        </li>
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handlePasteInput"
        >
          <Icon name="ri:clipboard-line" class="size-4" />
          <span>粘贴</span>
        </li>

        <!-- 如果在输入框内有选中文字，显示搜索功能 -->
        <template v-if="inputTarget && inputTarget.selectionStart !== inputTarget.selectionEnd">
          <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @click="handleSiteSearch"
          >
            <Icon name="ri:search-line" class="size-4" />
            <span>站内搜索</span>
          </li>
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @click="handleBaiduSearch"
          >
            <Icon name="ri:baidu-fill" class="size-4" />
            <span>百度搜索</span>
          </li>
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @click="handleBingSearch"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="size-4" width="256" height="388" viewBox="0 0 256 388">
              <defs>
                <radialGradient
                  id="SVGGZQEKcDW"
                  cx="93.717%"
                  cy="77.818%"
                  r="143.121%"
                  fx="93.717%"
                  fy="77.818%"
                  gradientTransform="matrix(-.65486 -.5438 .75575 -.4712 .963 1.654)"
                >
                  <stop offset="0%" stop-color="#00cacc" />
                  <stop offset="100%" stop-color="#048fce" />
                </radialGradient>
                <radialGradient
                  id="SVG8Pn4lbDv"
                  cx="13.893%"
                  cy="71.448%"
                  r="150.086%"
                  fx="13.893%"
                  fy="71.448%"
                  gradientTransform="matrix(.55155 -.39387 .23634 .91917 -.107 .112)"
                >
                  <stop offset="0%" stop-color="#00bbec" />
                  <stop offset="100%" stop-color="#2756a9" />
                </radialGradient>
                <linearGradient id="SVGavx67sXC" x1="50%" x2="50%" y1="0%" y2="100%">
                  <stop offset="0%" stop-color="#00bbec" />
                  <stop offset="100%" stop-color="#2756a9" />
                </linearGradient>
              </defs>
              <path
                fill="url(#SVGGZQEKcDW)"
                d="M129.424 122.047c-7.133.829-12.573 6.622-13.079 13.928c-.218 3.147-.15 3.36 6.986 21.722c16.233 41.774 20.166 51.828 20.827 53.243c1.603 3.427 3.856 6.65 6.672 9.544c2.16 2.22 3.585 3.414 5.994 5.024c4.236 2.829 6.337 3.61 22.818 8.49c16.053 4.754 24.824 7.913 32.381 11.664c9.791 4.86 16.623 10.387 20.944 16.946c3.1 4.706 5.846 13.145 7.04 21.64c.468 3.321.47 10.661.006 13.663c-1.008 6.516-3.021 11.976-6.101 16.545c-1.638 2.43-1.068 2.023 1.313-.939c6.74-8.379 13.605-22.7 17.108-35.687c4.24-15.718 4.817-32.596 1.66-48.57c-6.147-31.108-25.786-57.955-53.444-73.06c-1.738-.95-8.357-4.42-17.331-9.085a1633 1633 0 0 1-4.127-2.154c-.907-.477-2.764-1.447-4.126-2.154c-1.362-.708-5.282-2.75-8.711-4.539l-8.528-4.446a6021 6021 0 0 1-8.344-4.357c-8.893-4.655-12.657-6.537-13.73-6.863c-1.125-.343-3.984-.782-4.701-.723c-.152.012-.838.088-1.527.168"
              />
              <path
                fill="url(#SVG8Pn4lbDv)"
                d="M148.81 277.994c-.493.292-1.184.714-1.537.938c-.354.225-1.137.712-1.743 1.083a8315 8315 0 0 0-13.204 8.137a2848 2848 0 0 0-8.07 4.997a388 388 0 0 1-3.576 2.198c-.454.271-2.393 1.465-4.31 2.654a2652 2652 0 0 1-7.427 4.586a3958 3958 0 0 0-8.62 5.316a3011 3011 0 0 1-7.518 4.637c-1.564.959-3.008 1.885-3.21 2.058c-.3.257-14.205 8.87-21.182 13.121c-5.3 3.228-11.43 5.387-17.705 6.235c-2.921.395-8.45.396-11.363.003c-7.9-1.067-15.176-4.013-21.409-8.666c-2.444-1.826-7.047-6.425-8.806-8.8c-4.147-5.598-6.829-11.602-8.218-18.396c-.32-1.564-.622-2.884-.672-2.935c-.13-.13.105 2.231.528 5.319c.44 3.211 1.377 7.856 2.387 11.829c7.814 30.743 30.05 55.749 60.15 67.646c8.668 3.424 17.415 5.582 26.932 6.64c3.576.4 13.699.56 17.43.276c17.117-1.296 32.02-6.334 47.308-15.996c1.362-.86 3.92-2.474 5.685-3.585a877 877 0 0 0 4.952-3.14c.958-.615 2.114-1.341 2.567-1.614a91 91 0 0 0 2.018-1.268c.656-.424 3.461-2.2 6.235-3.944l11.092-7.006l3.809-2.406l.137-.086l.42-.265l.199-.126l2.804-1.771l9.69-6.121c12.348-7.759 16.03-10.483 21.766-16.102c2.392-2.342 5.997-6.34 6.176-6.848c.037-.104.678-1.092 1.424-2.197c3.036-4.492 5.06-9.995 6.064-16.484c.465-3.002.462-10.342-.005-13.663c-.903-6.42-2.955-13.702-5.167-18.339c-3.627-7.603-11.353-14.512-22.453-20.076c-3.065-1.537-6.23-2.943-6.583-2.924c-.168.009-10.497 6.322-22.954 14.03c-12.457 7.71-23.268 14.4-24.025 14.87s-2.056 1.263-2.888 1.764z"
              />
              <path
                fill="url(#SVGavx67sXC)"
                d="m.053 241.013l.054 53.689l.695 3.118c2.172 9.747 5.937 16.775 12.482 23.302c3.078 3.07 5.432 4.922 8.768 6.896c7.06 4.177 14.657 6.238 22.978 6.235c8.716-.005 16.256-2.179 24.025-6.928c1.311-.801 6.449-3.964 11.416-7.029l9.032-5.572v-127.4l-.002-58.273c-.002-37.177-.07-59.256-.188-60.988c-.74-10.885-5.293-20.892-12.948-28.461c-2.349-2.323-4.356-3.875-10.336-7.99a25160 25160 0 0 1-12.104-8.336L28.617 5.835C22.838 1.85 22.386 1.574 20.639.949C18.367.136 15.959-.163 13.67.084C6.998.804 1.657 5.622.269 12.171C.053 13.191.013 26.751.01 100.35l-.003 86.975H0z"
              />
            </svg>
            <span>Bing搜索</span>
          </li>
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @click="handleGoogleSearch"
          >
            <Icon name="ri:google-fill" class="size-4" />
            <span>Google搜索</span>
          </li>
        </template>

        <!-- 转大写功能（非评论区显示） -->
        <template v-if="!isCommentArea">
          <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @click="handleToUpperCase"
          >
            <Icon name="ri:arrow-up-line" class="size-4" />
            <span>转大写</span>
          </li>
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @click="handleToLowerCase"
          >
            <Icon name="ri:arrow-down-line" class="size-4" />
            <span>转小写</span>
          </li>
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @click="handleCapitalize"
          >
            <Icon name="ri:text" class="size-4" />
            <span>首字母大写</span>
          </li>
        </template>

        <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
        <li
          class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
          @click="handleClearInput"
        >
          <Icon name="ri:delete-bin-line" class="size-4" />
          <span>清空</span>
        </li>
      </template>

      <!-- 富文本编辑器（contenteditable）菜单：编辑项 + 选中时搜索。
           @mousedown.prevent 防止点菜单项时焦点抢夺清空 contenteditable 选区（剪切/复制依赖选区保持）。 -->
      <template v-if="menuType === 'editable'">
        <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
        <li :class="editableItemClass(!editableCanUndo)" @mousedown.prevent @click="handleEditableUndo">
          <Icon name="ri:arrow-go-back-line" class="size-4" />
          <span>撤销</span>
        </li>
        <li :class="editableItemClass(!editableCanRedo)" @mousedown.prevent @click="handleEditableRedo">
          <Icon name="ri:arrow-go-forward-line" class="size-4" />
          <span>重做</span>
        </li>
        <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
        <li :class="editableItemClass(!editableHasSelection)" @mousedown.prevent @click="handleEditableCut">
          <Icon name="ri:scissors-cut-line" class="size-4" />
          <span>剪切</span>
        </li>
        <li :class="editableItemClass(!editableHasSelection)" @mousedown.prevent @click="handleEditableCopy">
          <Icon name="ri:file-copy-line" class="size-4" />
          <span>复制</span>
        </li>
        <li :class="editableItemClass()" @mousedown.prevent @click="handleEditablePaste">
          <Icon name="ri:clipboard-line" class="size-4" />
          <span>粘贴</span>
        </li>
        <li :class="editableItemClass()" @mousedown.prevent @click="handleEditableSelectAll">
          <Icon name="ri:checkbox-multiple-blank-line" class="size-4" />
          <span>全选</span>
        </li>
        <!-- 选中文字时附搜索（沿用 input 菜单范式，复用 handleSiteSearch/handleBaiduSearch 等） -->
        <template v-if="editableHasSelection">
          <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @mousedown.prevent
            @click="handleSiteSearch"
          >
            <Icon name="ri:search-line" class="size-4" />
            <span>站内搜索</span>
          </li>
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @mousedown.prevent
            @click="handleBaiduSearch"
          >
            <Icon name="ri:baidu-fill" class="size-4" />
            <span>百度搜索</span>
          </li>
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @mousedown.prevent
            @click="handleBingSearch"
          >
            <span class="uil--bing size-4" />
            <span>Bing搜索</span>
          </li>
          <li
            class="px-4 py-2 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2"
            @mousedown.prevent
            @click="handleGoogleSearch"
          >
            <Icon name="ri:google-fill" class="size-4" />
            <span>Google搜索</span>
          </li>
        </template>
      </template>

      <!-- 常驻显示的提示信息 -->
      <li class="border-t border-gray-200 dark:border-gray-700 my-1" />
      <li class="px-4 py-2 text-xs text-gray-400 dark:text-gray-500 flex items-center gap-2 cursor-default">
        <Icon name="ri:keyboard-line" class="size-3" />
        <span>按住 Ctrl 可打开原始菜单</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.context-menu {
  animation: fadeIn 0.15s ease-out;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: scale(0.95);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.uil--bing {
  display: inline-block;
  width: 1em;
  height: 1em;
  --svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' d='m10.1 8.6l1.7 4.3l2.8 1.3L9 17.5V3.4L5 2v17.8L9 22l10-5.8v-4.5z'/%3E%3C/svg%3E");
  background-color: currentColor;
  -webkit-mask-image: var(--svg);
  mask-image: var(--svg);
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-size: 100% 100%;
  mask-size: 100% 100%;
}
</style>
