<script setup lang="ts">
import type { AcceptableValue } from "reka-ui";

import { MAX_LIVE_PHOTO_BYTES, MAX_ATTACHMENT_BYTES, CSRF_TOKEN_ENDPOINT, CSRF_HEADER } from "#shared/constants";
import type {
  Attachment,
  Category,
  ContentMeta,
  ContentSaveResponse,
  CoversInput,
  Tag,
  Travel,
  ContentApiResponse,
} from "~/types/apis/admin/contents";
import type { CsrfResponse } from "~/types/apis/admin/categories";
import type { AttachmentUploadOptions } from "~/types/apis/attachments-upload";
import type { SaveResult } from "~/types/composables/editor-autosave";

const route = useRoute();
const router = useRouter();
const toast = useToast();
const { confirm } = useConfirm();

const csrfToken = ref("");

// CSRF token 未就绪（onMounted 拉取失败/尚未返回）时拦截写请求，避免必 403 的空请求
const ensureCsrf = (): boolean => {
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return false;
  }
  return true;
};

// 判断是新建还是编辑
const isEdit = computed(() => !!route.query.cid);
const contentId = ref<number | null>(null);
watch(
  () => route.query.cid,
  newCid => {
    // 仅接受正整数 cid，避免非数字字符串被 Number() 成 NaN 后拼出 /api/admin/contents/NaN
    const parsed = newCid ? Number(newCid) : NaN;
    contentId.value = Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  },
  { immediate: true },
);

const activeTab = ref("content");
// 编辑页首帧即给骨架屏：isEdit 在 SSR 时即可由 route.query.cid 判定，loading 初始即 true，
// 避免先渲染空编辑器再切骨架再灌内容的三段式闪烁；新建页 isEdit=false → 直接显示空编辑器；
// 非法 ?cid（Number() 为 NaN → contentId 为 null）时 loading 为 false，不会让骨架屏卡死。
const loading = ref(isEdit.value && !!contentId.value);
// 保存进行中状态（独立于 loading）：loading 仅反映首次加载（骨架屏）；保存不再置 loading，
// 否则保存期间骨架屏 v-if 成立 → 编辑器卸载重挂 → 闪烁 + 光标丢失。
const saving = ref(false);

// 跟踪是否有未保存的更改
const hasUnsavedChanges = ref(false);

// 保存初始内容用于比较
const initialContent = ref("");
const initialTitle = ref("");
const initialDescription = ref("");
const initialSlug = ref("");
const initialCoversInput = ref("");
const initialStatus = ref("");
const initialPublishDate = ref("");
const initialScheduledAt = ref("");
const initialShowToc = ref(false);
const initialManyCovers = ref(false);
const initialCategoryIds = ref<number[]>([]);
const initialTagIds = ref<number[]>([]);

const title = ref("");
const description = ref("");
const slug = ref("");
const content = ref("");
const publishDate = ref("");
const scheduledAt = ref(""); // 定时发布时间（待发布），与 publishDate（回写发布时间）语义独立
const showToc = ref(false);
const manyCovers = ref(false);
const status = ref("published"); // draft | published
const coversInput = ref(""); // 封面输入，格式: 封面 || 标题
const markdownEditorRef = ref<InstanceType<typeof import("~/components/MarkdownEditor.vue").default> | null>(null);
// 草稿云端同步状态（独立于 useEditorAutosave 的 lastSavedAt，仅用于 PATCH autosave 指示）
const cloudSyncedAt = ref<number | null>(null);
const cloudSyncing = ref(false);
const cloudSyncError = ref<string | null>(null);

// 分类相关
const categories = ref<Category[]>([]);
const selectedCategoryIds = ref<number[]>([]);

// 标签相关
const tagList = ref<Tag[]>([]);
const selectedTagIds = ref<number[]>([]);

// 获取分类列表
const fetchCategories = async () => {
  try {
    const res = await $fetch<Category[]>("/api/admin/categories");
    categories.value = res || [];
  } catch (error) {
    console.error("获取分类失败:", error);
  }
};

// 获取标签列表
const fetchTags = async () => {
  try {
    const res = await $fetch<Tag[]>("/api/admin/tags");
    tagList.value = res || [];
  } catch (error) {
    console.error("获取标签失败:", error);
  }
};

// 获取文章的分类
const fetchContentCategories = async () => {
  if (!contentId.value) return;

  try {
    const res = await $fetch(`/api/admin/content-categories/${contentId.value}`);
    if (res?.success) {
      selectedCategoryIds.value = res.data.map((c: ContentMeta) => c.mid);
    }
  } catch (error) {
    console.error("获取文章分类失败:", error);
  }
};

// 获取文章的标签
const fetchContentTags = async () => {
  if (!contentId.value) return;

  try {
    const res = await $fetch(`/api/admin/content-tags/${contentId.value}`);
    if (res?.success) {
      selectedTagIds.value = res.data.map((t: ContentMeta) => t.mid);
    }
  } catch (error) {
    console.error("获取文章标签失败:", error);
  }
};

// 保存文章分类
const saveContentCategories = async () => {
  if (!contentId.value) return;

  // 不吞异常：由 saveContent 统一处理，失败须保留未保存状态并提示（见 saveContent 内注释）
  await $fetch(`/api/admin/content-categories/${contentId.value}`, {
    method: "PUT",
    body: { categoryIds: selectedCategoryIds.value, csrfToken: csrfToken.value },
  });
};

// 保存文章标签
const saveContentTags = async () => {
  if (!contentId.value) return;

  // 不吞异常：由 saveContent 统一处理，失败须保留未保存状态并提示（见 saveContent 内注释）
  await $fetch(`/api/admin/content-tags/${contentId.value}`, {
    method: "PUT",
    body: { tagIds: selectedTagIds.value, csrfToken: csrfToken.value },
  });
};

// 切换分类选择
const toggleCategory = (categoryId: number, checked: boolean) => {
  const index = selectedCategoryIds.value.indexOf(categoryId);
  if (checked && index === -1) {
    selectedCategoryIds.value.push(categoryId);
  } else if (!checked && index > -1) {
    // 检查是否是最后一个分类
    if (selectedCategoryIds.value.length <= 1) {
      toast.error({
        message: "至少需要选择一个分类",
      });
      return;
    }
    selectedCategoryIds.value.splice(index, 1);
  }
};

// 切换标签选择
const toggleTag = (tagId: number, checked: boolean) => {
  const index = selectedTagIds.value.indexOf(tagId);
  if (checked && index === -1) {
    selectedTagIds.value.push(tagId);
  } else if (!checked && index > -1) {
    selectedTagIds.value.splice(index, 1);
  }
};

// 旅行地图地点关联
const travels = ref<Travel[]>([]);
const travelKeyword = ref("");
const selectedTravelId = ref("");
const travelPending = ref(false);

// 获取全部旅行地点
const travelFetchSeq = ref(0);
const fetchTravels = async () => {
  const seq = ++travelFetchSeq.value;
  try {
    const res = await $fetch<Travel[]>("/api/admin/travels");
    if (seq !== travelFetchSeq.value) return;
    travels.value = Array.isArray(res) ? res : [];
  } catch (error) {
    console.error("获取旅行地点失败:", error);
    if (seq !== travelFetchSeq.value) return;
    travels.value = [];
  }
};

// 已关联到当前文章的地点（多对多：cids 包含当前文章 cid）
const associatedTravels = computed(() => {
  const pid = contentId.value;
  return pid != null ? travels.value.filter(t => (t.cids ?? []).includes(pid)) : [];
});

// 可添加的地点：尚未关联到当前文章（多对多下添加不影响其他文章）
const availableTravels = computed(() => {
  const pid = contentId.value;
  const q = travelKeyword.value.trim().toLowerCase();
  return travels.value
    .filter(t => (pid != null ? !(t.cids ?? []).includes(pid) : true))
    .filter(t => {
      if (!q) return true;
      return (
        String(t.name || "")
          .toLowerCase()
          .includes(q) || String(t.id || "").includes(q)
      );
    });
});

// 多对多：增/减当前文章与某地点的关联，PUT 携带全量 cids
async function setTravelContent(travel: Travel, add: boolean) {
  const pid = contentId.value;
  if (pid == null) return;
  if (travelPending.value) return;
  travelPending.value = true;
  const current: number[] = Array.isArray(travel.cids) ? travel.cids : [];
  const next = add ? Array.from(new Set([...current, pid])) : current.filter((c: number) => c !== pid);
  try {
    await $fetch(`/api/admin/travels/${travel.id}`, {
      method: "PUT",
      body: {
        name: travel.name,
        desc: travel.desc,
        cover: travel.cover,
        cids: next,
        longitude: travel.longitude,
        latitude: travel.latitude,
        sort: travel.sort ?? 0,
        enabled: travel.enabled !== false,
        csrfToken: csrfToken.value,
      },
    });
    await fetchTravels();
  } catch (error) {
    console.error("更新旅行地点关联失败:", error);
    toast.error({ message: "更新关联失败" });
  } finally {
    travelPending.value = false;
  }
}

// 从下拉选择一个地点，添加关联
function onPickTravel(value: AcceptableValue) {
  const nextValue = value == null ? "" : String(value);
  selectedTravelId.value = nextValue;
  travelKeyword.value = "";
  const travel = travels.value.find(t => String(t.id) === nextValue);
  if (travel && contentId.value) {
    setTravelContent(travel, true).finally(() => {
      selectedTravelId.value = "";
    });
  } else {
    selectedTravelId.value = "";
  }
}

// 取消某地点与当前文章的关联
function disassociateTravel(travel: Travel) {
  setTravelContent(travel, false);
}

// 附件相关
const attachments = ref<Attachment[]>([]);
const uploading = ref(false);
const uploadProgress = ref(0);
const fileInputRef = ref<HTMLInputElement | null>(null);
const livePhotoInputRef = ref<HTMLInputElement | null>(null);
const dragOver = ref(false);

// 格式化文件大小
function formatImageDimensions(item: Attachment) {
  if (!item.width || !item.height) return "-";
  return `${item.width} × ${item.height}`;
}

// 获取附件列表
const fetchAttachments = async () => {
  if (!contentId.value) return;

  try {
    const res = await $fetch<{ success: boolean; data: Attachment[] }>(`/api/attachments/list?cid=${contentId.value}`);
    if (res?.success) {
      attachments.value = res.data || [];
    }
  } catch (error) {
    console.error("获取附件失败:", error);
  }
};

// 选择文件
const handleFileSelect = () => {
  fileInputRef.value?.click();
};

// 选择实况照片
const handleLivePhotoSelect = () => {
  livePhotoInputRef.value?.click();
};

// 处理文件选择
const handleFileChange = async (event: Event) => {
  const target = event.target as HTMLInputElement;
  const files = target.files;
  if (files && files.length > 0) {
    await uploadFiles(Array.from(files));
  }
  // 重置 input
  target.value = "";
};

// 处理实况照片选择
const handleLivePhotoFileChange = async (event: Event) => {
  const target = event.target as HTMLInputElement;
  const files = target.files;
  if (files && files.length > 0) {
    await uploadFiles(Array.from(files), { livePhoto: true });
  }
  target.value = "";
};

// 处理拖放
const handleDrop = async (event: DragEvent) => {
  event.preventDefault();
  dragOver.value = false;

  const files = event.dataTransfer?.files;
  if (files && files.length > 0) {
    await uploadFiles(Array.from(files));
  }
};

// 上传文件
const uploadFiles = async (files: File[], options: AttachmentUploadOptions = {}) => {
  // 重入守卫：拖放区/隐藏 input 未禁用，多入口并发时会污染共享 uploading/uploadProgress
  if (uploading.value) {
    toast.error({ message: "已有文件正在上传，请等待完成" });
    return;
  }
  if (!contentId.value) {
    toast.error({
      message: "请先保存文章",
      description: "需要先保存文章后才能上传附件",
    });
    return;
  }

  uploading.value = true;
  uploadProgress.value = 0;

  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i]!;
      const isLivePhoto = options.livePhoto === true;
      // 每轮都按「当前序号 / 总数」更新，含被类型/大小跳过的文件，避免进度卡在非满分
      uploadProgress.value = Math.round(((i + 1) / files.length) * 100);

      // 验证文件类型
      const allowedTypes = isLivePhoto
        ? ["image/jpeg", "image/jpg"]
        : ["image/jpeg", "image/jpg", "image/png", "image/gif", "image/webp", "video/mp4", "video/webm"];
      if (!allowedTypes.includes(file.type)) {
        toast.error({
          message: isLivePhoto ? "实况照片仅支持 JPEG" : "不支持的文件类型",
          description: file.name,
        });
        continue;
      }

      // 验证文件大小：普通附件 10MB，实况照片 50MB
      const maxSize = isLivePhoto ? MAX_LIVE_PHOTO_BYTES : MAX_ATTACHMENT_BYTES;
      if (file.size > maxSize) {
        toast.error({
          message: "文件过大",
          description: `${file.name} 超过 ${maxSize / 1024 / 1024}MB 限制`,
        });
        continue;
      }

      const formData = new FormData();
      formData.append("file", file);
      if (isLivePhoto) {
        formData.append("livePhoto", "true");
      }

      // CSRF token（统一用加载时取的 ref）
      if (csrfToken.value) {
        formData.append("csrfToken", csrfToken.value);
      }

      try {
        const res = await $fetch<{ success: boolean; data: Attachment }>(`/api/attachments/upload?cid=${contentId.value}`, {
          method: "POST",
          body: formData,
        });

        if (res?.success) {
          attachments.value.push(res.data);
          toast.success({
            message: isLivePhoto ? "实况照片上传成功" : "上传成功",
            description: file.name,
          });
        }
      } catch {
        toast.error({
          message: isLivePhoto ? "实况照片上传失败" : "上传失败",
          description: file.name,
        });
      }
    }
  } finally {
    uploading.value = false;
    uploadProgress.value = 0;
  }
};

// 取消关联附件
const deleteAttachment = async (attachment: Attachment) => {
  const confirmed = await confirm({
    title: "取消关联附件",
    description: `确定要取消关联附件 "${attachment.name}" 吗？`,
    variant: "destructive",
    confirmText: "确认取消关联",
    icon: "lucide:unlink",
  });
  if (!confirmed) return;
  if (!contentId.value) return;
  if (!ensureCsrf()) return;

  try {
    const params = new URLSearchParams({ cid: String(contentId.value) });

    await $fetch(`/api/attachments/${attachment.id}?${params}`, {
      method: "DELETE",
      headers: { [CSRF_HEADER]: csrfToken.value },
    });

    attachments.value = attachments.value.filter(a => a.id !== attachment.id);
    toast.success({
      message: "已取消关联",
    });
  } catch {
    toast.error({
      message: "取消关联失败",
    });
  }
};

// 复制链接
const copyLink = async (url: string) => {
  // 判断是否已经是完整的 URL（云存储）
  const isFullUrl = url.startsWith("http://") || url.startsWith("https://");
  const fullUrl = isFullUrl ? url : `${window.location.origin}${url}`;

  try {
    await navigator.clipboard.writeText(fullUrl);
    toast.success({
      message: "已复制链接",
      description: fullUrl,
    });
  } catch {
    toast.error({
      message: "复制失败",
    });
  }
};

// 获取文章数据
const fetchContent = async () => {
  if (!contentId.value) return;

  loading.value = true;
  try {
    const res = await $fetch<ContentApiResponse>(`/api/admin/contents/${contentId.value}`);
    if (res?.success) {
      const contentData = res.data;
      title.value = contentData.title || "";
      description.value = contentData.desc || "";
      slug.value = contentData.slug || "";
      content.value = contentData.content || "";
      manyCovers.value = contentData.many_covers || false;
      showToc.value = contentData.show_toc !== false;
      status.value = contentData.status === 1 ? "published" : "draft";

      // 解析封面数据：从 JSON 格式转为输入框格式
      if (contentData.covers) {
        try {
          const coversArray = JSON.parse(contentData.covers) as CoversInput[];
          coversInput.value = coversArray.map(c => `${c.url || c.cover}${c.title ? ` || ${c.title}` : ""}`).join("\n");
        } catch {
          coversInput.value = "";
        }
      } else {
        coversInput.value = "";
      }
      // 格式化发布日期为 datetime-local 输入格式（使用本地时间）
      if (contentData.create_time) {
        const date = new Date(contentData.create_time);
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        const hours = String(date.getHours()).padStart(2, "0");
        const minutes = String(date.getMinutes()).padStart(2, "0");
        publishDate.value = `${year}-${month}-${day}T${hours}:${minutes}`;
      }

      // 定时发布时间（与 publishDate 语义独立：「待发布」而非「回写发布时间」）。
      // 仅在 status=0 时携带；status=1 时清空控件避免误导。
      if (contentData.scheduled_at && contentData.status === 0) {
        const sd = new Date(contentData.scheduled_at);
        if (!Number.isNaN(sd.getTime())) {
          const y = sd.getFullYear();
          const m = String(sd.getMonth() + 1).padStart(2, "0");
          const d = String(sd.getDate()).padStart(2, "0");
          const hh = String(sd.getHours()).padStart(2, "0");
          const mm = String(sd.getMinutes()).padStart(2, "0");
          scheduledAt.value = `${y}-${m}-${d}T${hh}:${mm}`;
        }
      } else {
        scheduledAt.value = "";
      }

      // 同时获取附件列表和分类
      await Promise.all([fetchAttachments(), fetchContentCategories(), fetchContentTags()]);

      // 保存初始内容用于比较
      await nextTick();
      saveInitialContent();
    }
  } catch (e: unknown) {
    toast.error({
      message: "获取文章失败",
      error: e,
      description: "请稍后重试",
    });
  } finally {
    loading.value = false;
  }
};

// 保存初始内容
const saveInitialContent = () => {
  initialContent.value = content.value;
  initialTitle.value = title.value;
  initialDescription.value = description.value;
  initialSlug.value = slug.value;
  initialCoversInput.value = coversInput.value;
  initialStatus.value = status.value;
  initialPublishDate.value = publishDate.value;
  initialScheduledAt.value = scheduledAt.value;
  initialShowToc.value = showToc.value;
  initialManyCovers.value = manyCovers.value;
  initialCategoryIds.value = [...selectedCategoryIds.value];
  initialTagIds.value = [...selectedTagIds.value];
  hasUnsavedChanges.value = false;
};

// 检查是否有未保存的更改
const checkUnsavedChanges = () => {
  return (
    content.value !== initialContent.value ||
    title.value !== initialTitle.value ||
    description.value !== initialDescription.value ||
    slug.value !== initialSlug.value ||
    coversInput.value !== initialCoversInput.value ||
    status.value !== initialStatus.value ||
    publishDate.value !== initialPublishDate.value ||
    scheduledAt.value !== initialScheduledAt.value ||
    showToc.value !== initialShowToc.value ||
    manyCovers.value !== initialManyCovers.value ||
    JSON.stringify([...selectedCategoryIds.value].sort()) !== JSON.stringify([...initialCategoryIds.value].sort()) ||
    JSON.stringify([...selectedTagIds.value].sort()) !== JSON.stringify([...initialTagIds.value].sort())
  );
};

// —— Ctrl+S + 自动保存 + 会话/CSRF 过期防丢 ——
const { saveStatus, lastSavedAt, saveNow, markChanged, checkRecovery, refreshCsrf } = useEditorAutosave({
  kind: "content",
  recoveryKey: () => `imqi1-draft:content:${contentId.value ?? "new"}`,
  hasUnsaved: hasUnsavedChanges,
  csrfToken,
  save: saveContent,
  canAutosave: () => !!contentId.value,
  isPublishable: () => !!title.value.trim() && selectedCategoryIds.value.length > 0,
  serialize: () => ({
    title: title.value,
    desc: description.value,
    slug: slug.value,
    content: content.value,
    manyCovers: manyCovers.value,
    showToc: showToc.value,
    status: status.value,
    publishDate: publishDate.value,
    coversInput: coversInput.value,
    categoryIds: [...selectedCategoryIds.value],
    tagIds: [...selectedTagIds.value],
  }),
  applyRecovered: fields => {
    const f = fields as Record<string, unknown>;
    title.value = String(f.title ?? "");
    description.value = String(f.desc ?? "");
    slug.value = String(f.slug ?? "");
    content.value = String(f.content ?? "");
    manyCovers.value = Boolean(f.manyCovers);
    showToc.value = Boolean(f.showToc);
    status.value = String(f.status ?? "published");
    publishDate.value = String(f.publishDate ?? "");
    coversInput.value = String(f.coversInput ?? "");
    selectedCategoryIds.value = Array.isArray(f.categoryIds) ? (f.categoryIds as number[]) : [];
    selectedTagIds.value = Array.isArray(f.tagIds) ? (f.tagIds as number[]) : [];
  },
});

/** 已自动保存时间戳 → HH:MM */
function formatSavedTime(ts: number | null): string {
  if (!ts) return "";
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// 监听所有字段变化
watch(
  [content, title, description, slug, coversInput, status, publishDate, showToc, manyCovers, selectedCategoryIds, selectedTagIds],
  () => {
    hasUnsavedChanges.value = checkUnsavedChanges();
    if (hasUnsavedChanges.value) markChanged();
  },
  { deep: true },
);

// beforeunload 事件处理
const handleBeforeUnload = (e: BeforeUnloadEvent) => {
  if (hasUnsavedChanges.value) {
    e.preventDefault();
    e.returnValue = ""; // Chrome 需要设置 returnValue
    return "";
  }
};

// 保存文章。source 区分手动/自动：手动才弹 toast；自动保存校验失败返回 skipped（静默）。
async function saveContent(source: "manual" | "autosave"): Promise<SaveResult> {
  // 进行中守卫：避免 Ctrl+S 与自动保存/按钮保存并发；首次加载(loading)期间也拦截
  if (loading.value || saving.value) return { status: "skipped" };
  if (!csrfToken.value) {
    if (source === "manual") toast.error({ message: "会话已失效，请刷新页面后重试" });
    return { status: "skipped" };
  }
  // 保存前强制同步：把编辑器内容（可能还在防抖期内）冲刷到 content ref，避免输入丢失
  // 如果正在上传图片，会等待上传完成后再同步（避免占位 URL 落库）。
  // flush 必须包在 try/catch 里：它一旦抛错/挂起（编辑器未就绪或上传卡死），继续保存会用
  // 过期 content 落库——应中止并明确提示，而不是静默吞掉。
  try {
    await markdownEditorRef.value?.flush();
  } catch (error) {
    if (source === "manual") {
      toast.error({
        message: "同步编辑器内容失败，未保存",
        description: error instanceof Error ? error.message : "请检查编辑器状态后重试",
      });
    }
    return { status: "error", message: error instanceof Error ? error.message : "同步编辑器内容失败" };
  }
  if (!title.value) {
    if (source === "manual") toast.error({ message: "标题不能为空" });
    return { status: "skipped" };
  }

  // 检查是否至少选择了一个分类
  if (selectedCategoryIds.value.length === 0) {
    if (source === "manual") toast.error({ message: "至少需要选择一个分类" });
    return { status: "skipped" };
  }

  saving.value = true;

  try {
    // 处理封面数据：从输入框格式转为 JSON
    let coversValue = null;
    if (coversInput.value.trim()) {
      const lines = coversInput.value.trim().split("\n");
      const coversArray = lines
        .map(line => line.trim())
        .filter(line => line.length > 0)
        .map(line => {
          // 首段为 url，其余用 || 重新拼接为 title（容忍标题中含 ||）；空 url 丢弃。
          const [urlPart, ...titleParts] = line.split("||");
          const url = (urlPart || "").trim();
          if (!url) return null;
          return { url, title: titleParts.join("||").trim() };
        })
        .filter(c => c !== null);
      if (coversArray.length > 0) {
        coversValue = JSON.stringify(coversArray);
      }
    }

    const body = {
      title: title.value,
      desc: description.value,
      slug: slug.value,
      content: content.value,
      status: status.value === "published" ? 1 : 0,
      manyCovers: manyCovers.value,
      covers: coversValue,
      showToc: showToc.value,
      // datetime-local 裸串按解析方时区解释：必须先在浏览器转成绝对时刻（ISO），
      // 否则 UTC 容器会把东八区填的时间当 UTC 存（发布时间/定时发布同理，晚 8 小时）
      publishDate: publishDate.value ? new Date(publishDate.value).toISOString() : "",
      scheduledAt: scheduledAt.value ? new Date(scheduledAt.value).toISOString() : null,
      csrfToken: csrfToken.value,
    };

    let res: ContentSaveResponse;
    if (isEdit.value && contentId.value) {
      // 更新文章
      res = await $fetch<ContentSaveResponse>(`/api/admin/contents/${contentId.value}`, {
        method: "PUT",
        body,
      });
    } else {
      // 创建文章
      res = await $fetch<ContentSaveResponse>("/api/admin/contents", {
        method: "POST",
        body,
      });
    }

    if (res?.success) {
      if (source === "manual") {
        toast.success({
          message: isEdit.value ? "文章更新成功" : "文章创建成功",
        });
      }

      // 如果是新建，跳转到编辑页面
      if (!isEdit.value) {
        const newCid = res.data.cid;
        // 更新 contentId 引用
        contentId.value = newCid;
        await fetchAttachments();
        await router.push(`/admin/contents/edit?cid=${newCid}`);
      }

      // 保存分类/标签 —— 失败不吞：分类/标签是文章之外的独立提交，失败须保留未保存状态并明确提示，
      // 而非静默吞掉，否则下面 saveInitialContent() 会把 hasUnsavedChanges 重置为 false（用户误以为全部已保存）
      let relationSaveOk = true;
      try {
        await saveContentCategories();
        await saveContentTags();
      } catch (relationError) {
        relationSaveOk = false;
        if (source === "manual") {
          toast.error({
            message: "文章已保存，但分类/标签保存失败，请重试",
            error: relationError,
            description: "请稍后重试",
          });
        }
      }

      // 仅当分类/标签也保存成功时才更新初始内容（重置未保存标记）
      await nextTick();
      if (relationSaveOk) {
        saveInitialContent();
      }
      return { status: "saved" };
    }
    // res?.success 为假：按一般错误处理
    return { status: "error" };
  } catch (e: unknown) {
    const statusCode =
      e && typeof e === "object" && "statusCode" in e && typeof (e as { statusCode?: unknown }).statusCode === "number"
        ? (e as { statusCode: number }).statusCode
        : ((e && typeof e === "object" && "response" in e ? (e as { response?: { status?: number } }).response?.status : 0) ?? 0);
    // 401/403：会话或 CSRF token 过期 → 交给自动保存组合去备份/提示重新登录
    if (statusCode === 401 || statusCode === 403) {
      return { status: "expired" };
    }
    const msg =
      e && typeof e === "object" && "data" in e && e.data && typeof e.data === "object" && "message" in e.data
        ? String(e.data.message)
        : e instanceof Error
          ? e.message
          : "请稍后重试";
    if (source === "manual") {
      toast.error({
        message: "保存失败",
        error: e,
        description: "请稍后重试",
      });
    }
    return { status: "error", message: msg };
  } finally {
    saving.value = false;
  }
}

// 打开文章查看页面
const openContent = () => {
  if (!contentId.value) {
    toast.error({
      message: "请先保存文章",
    });
    return;
  }

  // 草稿未发布到前台，直接预览会 404。
  if (status.value !== "published") {
    toast.warning({
      message: "草稿文章暂不可在前台预览",
    });
    return;
  }

  // 使用已保存的分类/slug 生成预览链接，避免用未保存的本地编辑值导致前台 404
  if (initialCategoryIds.value.length === 0) {
    toast.error({
      message: "请先保存文章并选择分类",
    });
    return;
  }

  // 取已保存的第一个分类
  const categoryId = initialCategoryIds.value[0];
  const category = categories.value.find(c => c.mid === categoryId);

  // 分类缺失或分类未设 slug 时无法生成有效前台链接。
  if (!category || !category.slug) {
    toast.error({
      message: "分类信息错误或分类缺少 slug",
    });
    return;
  }

  // 使用已保存的 slug（或 cid）构建 URL
  const contentSlug = initialSlug.value || contentId.value;

  // 在新窗口打开（noopener 防止反向标签劫持）
  window.open(`/content/${category.slug}/${contentSlug}`, "_blank", "noopener");
};

// 页面加载时获取文章数据
onMounted(async () => {
  // 获取 CSRF token
  try {
    const csrfRes = await $fetch<CsrfResponse>(CSRF_TOKEN_ENDPOINT, { credentials: "include" });
    if (csrfRes?.data?.token) csrfToken.value = csrfRes.data.token;
  } catch (error) {
    console.error("获取 CSRF token 失败:", error);
  }

  fetchCategories();
  fetchTags();
  fetchTravels();
  if (isEdit.value && contentId.value) {
    await fetchContent();
    // 内容加载完成后检测本地过期草稿（若存在则提示恢复）
    await checkRecovery();
  } else {
    // 新建文章时，自动填充当前时间（使用本地时间，而非 UTC）
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    publishDate.value = `${year}-${month}-${day}T${hours}:${minutes}`;

    // 新建文章时也保存初始内容
    nextTick(async () => {
      saveInitialContent();
      // 新建场景也可能存在上次手动保存遇过期留下的本地备份，检测并提示恢复
      await checkRecovery();
    });
  }

  // 添加 beforeunload 事件监听器
  window.addEventListener("beforeunload", handleBeforeUnload);
});

// 组件卸载时移除事件监听器
onUnmounted(() => {
  window.removeEventListener("beforeunload", handleBeforeUnload);
  if (cloudSyncTimer) clearInterval(cloudSyncTimer);
});

// 草稿云端同步：每 30s 把当前 content PATCH 到服务端（仅 status=0 草稿，公开路由不渲染）
// 与 useEditorAutosave 互补 —— 后者负责 Ctrl+S/2s 内的全量保存（含 title/tags/封面）；
// 云端 PATCH 只同步正文，单条小请求、不带元数据，写作期间不影响其他字段。
const CLOUD_SYNC_INTERVAL_MS = 30_000;
let cloudSyncTimer: ReturnType<typeof setInterval> | null = null;
let lastCloudSyncContent = "";

async function syncDraftToCloud() {
  if (!contentId.value) return;
  if (!import.meta.client) return;
  // 仅草稿云同步：已发布内容改动走全量保存（PUT 带 ISR 失效），避免半成品上线
  if (status.value !== "draft") return;
  if (cloudSyncing.value) return;
  // 内容未变更不重复发；空字符串也跳过（用户刚开页面/还没写）
  if (content.value === lastCloudSyncContent) return;
  cloudSyncing.value = true;
  cloudSyncError.value = null;
  try {
    // csrf_token 1h 过期：长文写作超 1h 时先刷新再发，否则云端同步会静默 403 到手动保存为止
    await refreshCsrf();
    await $fetch(`/api/admin/contents/${contentId.value}/autosave`, {
      method: "PATCH",
      body: { content: content.value, csrfToken: csrfToken.value },
    });
    lastCloudSyncContent = content.value;
    cloudSyncedAt.value = Date.now();
  } catch (e) {
    // 401/403 的会话过期兜底由 useEditorAutosave 负责；这里只标记通用错误展示在侧栏
    cloudSyncError.value = e instanceof Error ? e.message : "云端同步失败";
  } finally {
    cloudSyncing.value = false;
  }
}

onMounted(() => {
  if (contentId.value) {
    lastCloudSyncContent = content.value;
    cloudSyncTimer = setInterval(syncDraftToCloud, CLOUD_SYNC_INTERVAL_MS);
  }
});

// 监听 contentId 变化，自动填充 slug
watch(contentId, newCid => {
  if (newCid && !slug.value) {
    slug.value = String(newCid);
  }
});
</script>

<template>
  <AdminLayout>
    <!-- 骨架屏 -->
    <div v-if="loading && isEdit" class="flex flex-col lg:flex-row gap-4 lg:gap-6">
      <!-- 左侧主内容区骨架屏 -->
      <div class="flex-1 space-y-4 lg:space-y-6">
        <!-- Tabs 导航骨架屏 -->
        <div class="grid grid-cols-3 gap-2">
          <div class="h-10 bg-muted rounded animate-pulse" />
          <div class="h-10 bg-muted rounded animate-pulse" />
          <div class="h-10 bg-muted rounded animate-pulse" />
        </div>

        <!-- 文章内容骨架屏 -->
        <Card class="overflow-hidden p-0">
          <CardContent class="p-4 lg:p-6">
            <div class="space-y-3">
              <div v-for="i in 8" :key="i" class="space-y-2">
                <div class="h-4 bg-muted rounded animate-pulse" />
                <div class="h-4 bg-muted rounded w-5/6 animate-pulse" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <!-- 右侧设置栏骨架屏 -->
      <div class="w-full lg:w-80 space-y-4 lg:space-y-6">
        <!-- 发布设置骨架屏 -->
        <Card>
          <CardHeader>
            <div class="h-5 bg-muted rounded w-20 animate-pulse" />
          </CardHeader>
          <CardContent class="space-y-4">
            <div class="space-y-2">
              <div class="h-4 bg-muted rounded w-16 animate-pulse" />
              <div class="flex gap-2">
                <div class="h-10 bg-muted rounded flex-1 animate-pulse" />
                <div class="h-10 bg-muted rounded flex-1 animate-pulse" />
              </div>
            </div>
            <div class="space-y-2">
              <div class="h-4 bg-muted rounded w-20 animate-pulse" />
              <div class="h-10 bg-muted rounded animate-pulse" />
            </div>
            <div class="flex items-center justify-between">
              <div class="space-y-1">
                <div class="h-4 bg-muted rounded w-16 animate-pulse" />
                <div class="h-3 bg-muted rounded w-32 animate-pulse" />
              </div>
              <div class="size-10 bg-muted rounded animate-pulse" />
            </div>
          </CardContent>
        </Card>

        <!-- 分类设置骨架屏 -->
        <Card>
          <CardHeader>
            <div class="h-5 bg-muted rounded w-20 animate-pulse" />
          </CardHeader>
          <CardContent class="space-y-4">
            <div class="space-y-2">
              <div class="h-4 bg-muted rounded w-16 animate-pulse" />
              <div class="flex gap-2">
                <div class="h-10 bg-muted rounded flex-1 animate-pulse" />
                <div class="h-10 bg-muted rounded w-10 animate-pulse" />
              </div>
            </div>
            <div class="space-y-2">
              <div class="h-4 bg-muted rounded w-16 animate-pulse" />
              <div class="h-10 bg-muted rounded animate-pulse" />
            </div>
          </CardContent>
        </Card>

        <!-- 操作按钮骨架屏 -->
        <Card>
          <CardContent class="pt-6 space-y-2">
            <div class="h-10 bg-muted rounded w-full animate-pulse" />
            <div class="h-10 bg-muted rounded w-full animate-pulse" />
          </CardContent>
        </Card>
      </div>
    </div>

    <!-- 实际内容 -->
    <div v-else class="flex flex-col lg:flex-row gap-4 lg:gap-6">
      <!-- 左侧主内容区 -->
      <div class="flex-1 space-y-4 lg:space-y-6">
        <!-- Tabs 导航 -->
        <Tabs v-model="activeTab" default-value="content">
          <TabsList class="grid w-full grid-cols-4">
            <TabsTrigger value="content" class="text-sm">
              <Icon name="lucide:file-text" class="mr-1 sm:mr-2 size-4" />
              <span class="hidden sm:inline">富文本</span>
              <span class="sm:hidden">富文本</span>
            </TabsTrigger>
            <TabsTrigger value="md" class="text-sm">
              <Icon name="lucide:code" class="mr-1 sm:mr-2 size-4" />
              <span class="hidden sm:inline">Markdown</span>
              <span class="sm:hidden">MD</span>
            </TabsTrigger>
            <TabsTrigger value="settings" class="text-sm">
              <Icon name="lucide:settings" class="mr-1 sm:mr-2 size-4" />
              <span class="hidden sm:inline">文章设置</span>
              <span class="sm:hidden">设置</span>
            </TabsTrigger>
            <TabsTrigger value="attachments" class="text-sm">
              <Icon name="lucide:paperclip" class="mr-1 sm:mr-2 size-4" />
              <span class="hidden sm:inline">附件管理</span>
              <span class="sm:hidden">附件</span>
              <Badge v-if="attachments.length > 0" variant="secondary" class="ml-1 sm:ml-2">
                {{ attachments.length }}
              </Badge>
            </TabsTrigger>
          </TabsList>

          <!-- 富文本 / Markdown 源码：单个编辑器实例，由 activeTab（顶层 tab）驱动视图模式 -->
          <div v-show="activeTab === 'content' || activeTab === 'md'" class="mt-6">
            <Card class="overflow-hidden p-0!">
              <CardContent class="p-0!">
                <MarkdownEditor
                  ref="markdownEditorRef"
                  v-model="content"
                  :content-id="contentId ?? undefined"
                  :view-mode="activeTab === 'md' ? 'md' : 'rich'"
                  @attachment-updated="fetchAttachments"
                />
              </CardContent>
            </Card>
          </div>

          <!-- 文章设置 Tab -->
          <TabsContent value="settings" class="mt-6 space-y-6">
            <!-- 基本信息 -->
            <Card>
              <CardHeader>
                <CardTitle>基本信息</CardTitle>
                <CardDescription>设置文章的基本属性</CardDescription>
              </CardHeader>
              <CardContent class="space-y-4">
                <!-- 标题 -->
                <div class="space-y-2">
                  <Label for="title">文章标题</Label>
                  <Input id="title" v-model="title" placeholder="请输入文章标题" class="text-lg font-medium" />
                </div>

                <!-- 描述 -->
                <div class="space-y-2">
                  <Label for="description">文章描述</Label>
                  <Textarea id="description" v-model="description" placeholder="请输入文章描述，用于 SEO 和分享" :rows="2" />
                </div>

                <!-- Slug -->
                <div class="space-y-2">
                  <Label for="slug">文章 Slug</Label>
                  <div class="flex items-center gap-2">
                    <span class="text-sm text-muted-foreground">/&lt;category_slug&gt;/</span>
                    <Input id="slug" v-model="slug" placeholder="article-slug" class="flex-1" />
                  </div>
                  <p class="text-xs text-muted-foreground">文章的唯一标识符，用于 URL，留空将自动生成</p>
                </div>
              </CardContent>
            </Card>

            <!-- 封面设置 -->
            <Card>
              <CardHeader>
                <CardTitle>封面设置</CardTitle>
                <CardDescription>设置文章封面图片，每行一个封面</CardDescription>
              </CardHeader>
              <CardContent class="space-y-4">
                <!-- 多封面开关 -->
                <div class="flex items-center justify-between">
                  <div class="space-y-0.5">
                    <Label>启用多封面</Label>
                    <p class="text-xs text-muted-foreground">开启后可以设置多张封面轮播显示</p>
                  </div>
                  <Switch v-model="manyCovers" />
                </div>

                <!-- 封面输入 -->
                <div class="space-y-2">
                  <Label for="coversInput">封面列表</Label>
                  <Textarea
                    id="coversInput"
                    v-model="coversInput"
                    :rows="4"
                    placeholder="每行一个封面，格式：&#10;封面图片地址 || 标题&#10;&#10;示例：&#10;/uploads/cover1.jpg || 文章封面1&#10;/uploads/cover2.jpg || 文章封面2"
                    class="font-mono text-sm"
                  />
                  <p class="text-xs text-muted-foreground">一行一个封面，使用 || 分隔图片地址和标题。如只有图片地址则不显示标题。</p>
                </div>
              </CardContent>
            </Card>

            <!-- 地图地点 -->
            <Card>
              <CardHeader>
                <CardTitle>地图地点</CardTitle>
                <CardDescription>管理与此文章关联的旅行地图地点</CardDescription>
              </CardHeader>
              <CardContent class="space-y-4">
                <template v-if="contentId">
                  <!-- 已关联 -->
                  <div v-if="associatedTravels.length > 0" class="space-y-2">
                    <Label>已关联地点</Label>
                    <div class="space-y-2">
                      <div v-for="t in associatedTravels" :key="t.id" class="flex items-center justify-between gap-2 border rounded-md p-2">
                        <div class="min-w-0">
                          <p class="text-sm font-medium truncate">{{ t.name }}</p>
                          <p class="text-xs text-muted-foreground font-mono truncate">
                            {{ Number(t.longitude).toFixed(4) }}, {{ Number(t.latitude).toFixed(4) }}
                          </p>
                        </div>
                        <AdminUiButton
                          variant="ghost"
                          size="icon"
                          class="size-7 shrink-0 text-destructive hover:text-destructive"
                          title="取消关联"
                          @click="disassociateTravel(t)"
                        >
                          <Icon name="lucide:x" class="size-4" />
                        </AdminUiButton>
                      </div>
                    </div>
                  </div>
                  <p v-else class="text-xs text-muted-foreground">暂未关联任何地图地点</p>

                  <!-- 添加关联 -->
                  <div v-if="travels.length > 0" class="space-y-2">
                    <Label>添加地点</Label>
                    <Select v-model="selectedTravelId" @update:model-value="onPickTravel">
                      <SelectTrigger>
                        <SelectValue placeholder="选择要关联的地点" />
                      </SelectTrigger>
                      <SelectContent class="max-h-72">
                        <div class="sticky top-0 z-10 bg-popover p-1">
                          <Input v-model="travelKeyword" placeholder="搜索地点名称或 ID" class="h-8" @keydown.stop />
                        </div>
                        <SelectItem v-for="t in availableTravels" :key="t.id" :value="String(t.id)">
                          <span class="truncate">{{ t.name }}</span>
                          <span class="text-xs text-muted-foreground">
                            {{ (t.cids?.length ?? 0) > 0 ? `已关联 ${t.cids.length} 篇` : "未关联" }}
                          </span>
                        </SelectItem>
                        <div v-if="availableTravels.length === 0" class="px-2 py-3 text-center text-sm text-muted-foreground">
                          没有可关联的地点
                        </div>
                      </SelectContent>
                    </Select>
                    <p class="text-xs text-muted-foreground">一个地点可关联多篇文章，可自由添加/移除。</p>
                  </div>
                  <div v-else class="text-xs text-muted-foreground">还没有地图地点，请先到「旅行地点」管理中创建。</div>
                </template>
                <p v-else class="text-xs text-muted-foreground">请先保存文章后再关联地图地点</p>
              </CardContent>
            </Card>
          </TabsContent>

          <!-- 附件管理 Tab -->
          <TabsContent value="attachments" class="mt-6">
            <!-- 隐藏的文件输入 -->
            <input ref="fileInputRef" type="file" class="hidden" accept="image/*,video/*" multiple @change="handleFileChange" />
            <input
              ref="livePhotoInputRef"
              type="file"
              class="hidden"
              accept="image/jpeg,image/jpg"
              multiple
              @change="handleLivePhotoFileChange"
            />

            <Card>
              <CardHeader>
                <div class="flex items-center justify-between">
                  <div>
                    <CardTitle>文章附件</CardTitle>
                    <CardDescription>管理此文章的图片和视频附件</CardDescription>
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    <AdminUiButton :disabled="uploading" @click="handleLivePhotoSelect">
                      <Icon
                        :name="uploading ? 'lucide:loader-2' : 'lucide:aperture'"
                        :class="{ 'animate-spin': uploading }"
                        class="mr-2 size-4"
                      />
                      上传实况照片
                    </AdminUiButton>
                    <AdminUiButton :disabled="uploading" @click="handleFileSelect">
                      <Icon
                        :name="uploading ? 'lucide:loader-2' : 'lucide:upload'"
                        :class="{ 'animate-spin': uploading }"
                        class="mr-2 size-4"
                      />
                      {{ uploading ? `上传中 ${uploadProgress}%` : "上传附件" }}
                    </AdminUiButton>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <!-- 拖拽上传区域 -->
                <div
                  v-if="attachments.length === 0"
                  class="border-2 border-dashed rounded-lg p-12 text-center transition-colors cursor-pointer"
                  :class="dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/25'"
                  @dragover.prevent="dragOver = true"
                  @dragleave.prevent="dragOver = false"
                  @drop.prevent="handleDrop"
                  @click="handleFileSelect"
                >
                  <Icon name="lucide:paperclip" class="size-16 text-muted-foreground/30 mx-auto mb-4" />
                  <p class="text-muted-foreground text-lg mb-2">拖拽文件到此处</p>
                  <p class="text-sm text-muted-foreground mb-4">或点击选择文件</p>
                  <p class="text-xs text-muted-foreground">
                    支持 JPG、PNG、GIF、WebP、MP4、WebM，最大 10MB；实况照片请点专用入口上传 JPEG，最大 50MB，保留原文件不转格式
                  </p>
                </div>

                <!-- 附件列表 -->
                <div v-else class="space-y-4">
                  <!-- 上传区域（有附件时显示小一点） -->
                  <div
                    class="border-2 border-dashed rounded-lg p-6 text-center transition-colors cursor-pointer"
                    :class="dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/25'"
                    @dragover.prevent="dragOver = true"
                    @dragleave.prevent="dragOver = false"
                    @drop.prevent="handleDrop"
                    @click="handleFileSelect"
                  >
                    <Icon name="lucide:plus" class="size-6 text-muted-foreground/30 mx-auto mb-2" />
                    <p class="text-sm text-muted-foreground">点击或拖拽上传更多附件</p>
                    <p class="text-xs text-muted-foreground mt-1">实况照片请使用上方专用入口，上传时不转格式</p>
                  </div>

                  <!-- 类型筛选 -->
                  <div class="flex items-center gap-4">
                    <span class="text-sm text-muted-foreground">筛选:</span>
                    <div class="flex gap-2">
                      <Badge variant="outline" class="cursor-pointer">全部 ({{ attachments.length }})</Badge>
                      <Badge variant="outline" class="cursor-pointer">图片</Badge>
                      <Badge variant="outline" class="cursor-pointer">视频</Badge>
                    </div>
                  </div>

                  <!-- 附件网格 -->
                  <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div v-for="item in attachments" :key="item.id" class="group relative border rounded-lg overflow-hidden">
                      <!-- 预览图 -->
                      <div class="aspect-square bg-muted flex items-center justify-center overflow-hidden">
                        <img
                          v-if="item.type === 'image'"
                          :src="item.url"
                          :alt="item.name"
                          class="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                        <div v-else class="flex flex-col items-center text-muted-foreground">
                          <Icon name="lucide:film" class="size-12 mb-2" />
                          <span class="text-xs">视频预览</span>
                        </div>
                      </div>

                      <!-- 操作遮罩 -->
                      <div
                        class="absolute inset-0 top-[calc(100%-40px)] bg-linear-to-t from-black/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-center gap-1 sm:gap-2 pb-2"
                      >
                        <AdminUiButton
                          variant="secondary"
                          size="sm"
                          class="h-7 text-xs px-2"
                          title="复制链接"
                          @click.stop="copyLink(item.url)"
                        >
                          <Icon name="lucide:copy" class="size-3" />
                        </AdminUiButton>
                        <AdminUiButton
                          variant="destructive"
                          size="sm"
                          class="h-7 text-xs px-2"
                          title="取消关联"
                          @click.stop="deleteAttachment(item)"
                        >
                          <Icon name="lucide:unlink" class="size-3" />
                        </AdminUiButton>
                      </div>

                      <!-- 信息 -->
                      <div class="p-2">
                        <p class="text-xs font-medium truncate" :title="item.name">
                          {{ item.name }}
                        </p>
                        <div class="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                          <span>{{ formatFileSize(item.size) }}</span>
                          <span v-if="item.type === 'image'">{{ formatImageDimensions(item) }}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <!-- 使用提示 -->
            <Card class="mt-4 bg-muted/50">
              <CardContent class="p-4">
                <div class="flex items-start gap-3">
                  <Icon name="lucide:info" class="size-5 text-muted-foreground mt-0.5" />
                  <div class="text-sm text-muted-foreground">
                    <p class="font-medium text-foreground mb-1">附件使用说明</p>
                    <ul class="space-y-1 list-disc list-inside">
                      <li>上传的附件可以插入到文章内容中</li>
                      <li>支持图片格式：JPG、PNG、GIF、WebP</li>
                      <li>支持视频格式：MP4、WebM</li>
                      <li>单个文件大小不超过 10MB</li>
                      <li>点击复制链接可获取附件 URL，用于 Markdown 中</li>
                    </ul>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      <!-- 右侧设置栏 -->
      <div class="w-full lg:w-80 space-y-4 lg:space-y-6">
        <!-- 发布设置 -->
        <Card>
          <CardHeader>
            <CardTitle class="text-base">发布设置</CardTitle>
          </CardHeader>
          <CardContent class="space-y-4">
            <!-- 发布状态 -->
            <div class="space-y-2">
              <Label>发布状态</Label>
              <div class="flex gap-2">
                <AdminUiButton :variant="status === 'draft' ? 'default' : 'outline'" class="flex-1" @click="status = 'draft'">
                  <Icon name="lucide:file" class="mr-1 sm:mr-2 size-4" />
                  <span class="text-sm">草稿</span>
                </AdminUiButton>
                <AdminUiButton :variant="status === 'published' ? 'default' : 'outline'" class="flex-1" @click="status = 'published'">
                  <Icon name="lucide:globe" class="mr-1 sm:mr-2 size-4" />
                  <span class="text-sm">发布</span>
                </AdminUiButton>
              </div>
            </div>

            <!-- 发布日期 -->
            <div class="space-y-2">
              <Label for="publishDate">发布日期</Label>
              <Input id="publishDate" v-model="publishDate" type="datetime-local" class="text-sm" />
            </div>

            <!-- 定时发布（与发布日期独立语义：未来某时刻自动发布） -->
            <div class="space-y-2">
              <div class="flex items-center justify-between gap-2">
                <Label for="scheduledAt">定时发布</Label>
                <button type="button" class="text-xs text-muted-foreground hover:text-foreground" @click="scheduledAt = ''">清除</button>
              </div>
              <Input id="scheduledAt" v-model="scheduledAt" type="datetime-local" class="text-sm" />
              <p class="text-xs text-muted-foreground">设置后到点自动发布；保存时若时间已过则清除定时（立即上线需另选「已发布」）</p>
            </div>

            <!-- 是否展示目录 -->
            <div class="flex items-center justify-between">
              <div class="space-y-0.5">
                <Label class="text-sm">展示目录</Label>
                <p class="text-xs text-muted-foreground">在文章侧边栏显示目录导航</p>
              </div>
              <Switch v-model="showToc" />
            </div>
          </CardContent>
        </Card>

        <!-- 分类设置 -->
        <Card>
          <CardHeader>
            <CardTitle class="text-base">分类设置</CardTitle>
          </CardHeader>
          <CardContent class="space-y-4">
            <div class="space-y-2">
              <Label>文章分类</Label>
              <div class="space-y-2 max-h-48 overflow-y-auto border rounded-md p-3">
                <div v-if="categories.length === 0" class="text-sm text-muted-foreground text-center py-4">暂无分类</div>
                <div v-else class="space-y-2">
                  <div v-for="category in categories" :key="category.mid" class="flex items-center space-x-2">
                    <Checkbox
                      :id="`category-${category.mid}`"
                      :model-value="selectedCategoryIds.includes(category.mid)"
                      @update:model-value="(checked: boolean | string | number | null) => toggleCategory(category.mid, !!checked)"
                    />
                    <Label :for="`category-${category.mid}`" class="text-sm font-normal cursor-pointer flex-1">
                      {{ category.name }}
                      <span class="text-xs text-muted-foreground">({{ category.contentCount }})</span>
                    </Label>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <!-- 标签设置 -->
        <Card>
          <CardHeader>
            <CardTitle class="text-base">标签设置</CardTitle>
          </CardHeader>
          <CardContent class="space-y-4">
            <div class="space-y-2">
              <Label>文章标签</Label>
              <div class="space-y-2 max-h-48 overflow-y-auto border rounded-md p-3">
                <div v-if="tagList.length === 0" class="text-sm text-muted-foreground text-center py-4">暂无标签</div>
                <div v-else class="space-y-2">
                  <div v-for="tag in tagList" :key="tag.mid" class="flex items-center space-x-2">
                    <Checkbox
                      :id="`tag-${tag.mid}`"
                      :model-value="selectedTagIds.includes(tag.mid)"
                      @update:model-value="(checked: boolean | string | number | null) => toggleTag(tag.mid, !!checked)"
                    />
                    <Label :for="`tag-${tag.mid}`" class="text-sm font-normal cursor-pointer flex-1">
                      {{ tag.name }}
                      <span class="text-xs text-muted-foreground">({{ tag.contentCount }})</span>
                    </Label>
                  </div>
                </div>
              </div>
              <p class="text-xs text-muted-foreground">标签为可选，文章可以不关联任何标签</p>
            </div>
          </CardContent>
        </Card>

        <!-- 操作按钮 -->
        <Card>
          <CardContent class="pt-6 space-y-2">
            <AdminUiButton class="w-full" size="lg" :disabled="loading || saving" @click="saveNow('manual')">
              <Icon name="lucide:save" class="mr-2 size-4" />
              {{ saving ? "保存中..." : "保存文章" }}
            </AdminUiButton>
            <!-- 自动保存/会话过期内联状态（非 toast） -->
            <div class="space-y-1 text-xs">
              <p v-if="saveStatus === 'saving'" class="flex items-center gap-1.5 text-muted-foreground">
                <Icon name="lucide:loader-2" class="size-3.5 animate-spin" /> 保存中…
              </p>
              <p v-else-if="saveStatus === 'saved'" class="text-emerald-600">已保存 {{ formatSavedTime(lastSavedAt) }}</p>
              <p v-else-if="saveStatus === 'unsaved'" class="text-amber-600">有未保存的更改，停笔后将自动保存</p>
              <p v-else-if="saveStatus === 'error'" class="text-destructive">保存失败，请重试</p>
              <div v-else-if="saveStatus === 'expired'" class="flex items-center justify-between gap-2 text-destructive">
                <span>登录已过期，内容已暂存本地</span>
                <AdminUiButton variant="outline" size="sm" class="h-6 text-xs" @click="saveNow('manual')">重试</AdminUiButton>
              </div>
              <!-- 云端同步指示：仅草稿模式触发，失败要可见（否则用户误以为稿子已同步） -->
              <p v-if="cloudSyncError" class="text-destructive">云端同步失败：{{ cloudSyncError }}</p>
              <p v-else-if="cloudSyncedAt && status === 'draft'" class="text-muted-foreground">
                草稿已云同步 {{ formatSavedTime(cloudSyncedAt) }}
              </p>
            </div>
            <AdminUiButton variant="outline" class="w-full" size="lg" :disabled="!contentId" @click="openContent">
              <Icon name="lucide:eye" class="mr-2 size-4" />
              查看本文章
            </AdminUiButton>
          </CardContent>
        </Card>
      </div>
    </div>
  </AdminLayout>
</template>
