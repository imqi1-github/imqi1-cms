<script setup lang="ts">
import type { AcceptableValue } from "reka-ui";

import type { AdminContent, AdminContentListResponse, Category, Tag } from "~/types/apis/admin/contents";
import type { CsrfResponse } from "~/types/apis/admin/categories";
import { CSRF_TOKEN_ENDPOINT, CSRF_HEADER } from "#shared/constants";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";

const router = useRouter();
const route = useRoute();
const toast = useToast();
const { confirm } = useConfirm();
const csrfToken = ref("");
const loading = ref(true);
const contents = ref<AdminContent[]>([]);
const categories = ref<Category[]>([]);
const tags = ref<Tag[]>([]);
const selectedCategory = ref<number | null>(null);
const selectedTag = ref<number | null>(null);
const selectedStatus = ref<number | null>(null);
const selectedIds = ref<number[]>([]);
const deleting = ref(false);
const fetchSeq = ref(0);

// 点赞管理：列表中每行展示点赞数；点开后弹 dialog 列出点赞明细 + 单条删除
const likesCountMap = ref<Record<number, number>>({});
const likesDialogOpen = ref(false);
const likesDialogCid = ref<number | null>(null);
const likesDialogTitle = ref("");
const likesDialogItems = ref<Array<{ id: number; fingerprint: string; ip: string | null; user_agent: string | null; create_time: string }>>(
  [],
);
const likesDialogLoading = ref(false);
const likesDialogTotal = ref(0);
const likesDialogDeleting = ref<number | null>(null);
// 每页条数走后台统一偏好（10/20/50 + 自定义）；pagination 里的 pageSize 只作占位，首帧响应会整体覆盖
const { pageSize } = useAdminPageSize(10);
const pagination = ref({
  page: 1,
  pageSize: pageSize.value,
  total: 0,
  totalPages: 0,
});

const statusOptions = [
  { value: null, label: "全部状态" },
  { value: 1, label: "已发布" },
  { value: 0, label: "草稿" },
];

const isAllSelected = computed(() => {
  return contents.value.length > 0 && selectedIds.value.length === contents.value.length;
});

const isIndeterminate = computed(() => {
  return selectedIds.value.length > 0 && selectedIds.value.length < contents.value.length;
});

const pageRange = computed(() => {
  const totalPages = pagination.value.totalPages;
  const current = pagination.value.page;
  const range: (number | string)[] = [];

  if (totalPages <= 7) {
    // Show all pages if 7 or fewer
    for (let i = 1; i <= totalPages; i++) {
      range.push(i);
    }
  } else {
    // Always show first page
    range.push(1);

    if (current <= 3) {
      // Near the start: 1 2 3 4 5 ... 10
      for (let i = 2; i <= 5; i++) {
        range.push(i);
      }
      range.push("...");
      range.push(totalPages);
    } else if (current >= totalPages - 2) {
      // Near the end: 1 ... 6 7 8 9 10
      range.push("...");
      for (let i = totalPages - 4; i <= totalPages; i++) {
        range.push(i);
      }
    } else {
      // Middle: 1 ... 4 5 6 ... 10
      range.push("...");
      for (let i = current - 1; i <= current + 1; i++) {
        range.push(i);
      }
      range.push("...");
      range.push(totalPages);
    }
  }

  return range;
});

function toggleSelectAll() {
  if (isAllSelected.value) {
    selectedIds.value = [];
  } else {
    selectedIds.value = contents.value.map(p => p.cid);
  }
}

function toggleSelect(cid: number) {
  const index = selectedIds.value.indexOf(cid);
  if (index > -1) {
    selectedIds.value.splice(index, 1);
  } else {
    selectedIds.value.push(cid);
  }
}

async function fetchCategories() {
  try {
    categories.value = await $fetch<Category[]>("/api/admin/categories");
  } catch (error) {
    console.error("获取分类失败:", error);
    categories.value = [];
  }
}

async function fetchTags() {
  try {
    tags.value = await $fetch<Tag[]>("/api/admin/tags");
  } catch (error) {
    console.error("获取标签失败:", error);
    tags.value = [];
  }
}

async function fetchContents(page: number = 1, updateUrl: boolean = true) {
  page = Math.max(1, page);
  const seq = ++fetchSeq.value;
  loading.value = true;
  selectedIds.value = [];
  try {
    const params = new URLSearchParams({
      page: page.toString(),
      pageSize: pageSize.value.toString(),
    });

    if (selectedCategory.value) {
      params.append("category", selectedCategory.value.toString());
    }

    if (selectedTag.value) {
      params.append("tag", selectedTag.value.toString());
    }

    if (selectedStatus.value !== null) {
      params.append("status", selectedStatus.value.toString());
    }

    const res = await $fetch<AdminContentListResponse>(`/api/admin/contents?${params.toString()}`);
    if (seq !== fetchSeq.value) return;
    contents.value = res.data || [];
    pagination.value = res.pagination || pagination.value;

    // 删除/陈旧 URL 可能让请求页越界而返回空（如删光最后一页后 page 超出新 totalPages）：
    // 直接跳到最后一页，避免停留在空列表/越界页码（一次性跳转，不逐页回退）。
    if (contents.value.length === 0 && pagination.value.totalPages > 0 && pagination.value.page > pagination.value.totalPages) {
      return fetchContents(pagination.value.totalPages, updateUrl);
    }

    // 更新 URL（如果需要）
    if (updateUrl) {
      const query: Record<string, string> = {};
      if (page > 1) query.page = page.toString();
      if (selectedCategory.value) query.category = selectedCategory.value.toString();
      if (selectedTag.value) query.tag = selectedTag.value.toString();
      if (selectedStatus.value !== null) query.status = selectedStatus.value.toString();
      await router.push({ query });
    }
  } catch (error) {
    if (seq !== fetchSeq.value) return;
    console.error("获取文章失败:", error);
    contents.value = [];
  } finally {
    if (seq === fetchSeq.value) {
      loading.value = false;
    }
  }
}

function filterByCategory(categoryId: number | null) {
  selectedCategory.value = categoryId;
  fetchContents(1);
}

function filterByTag(tagId: number | null) {
  selectedTag.value = tagId;
  fetchContents(1);
}

function filterByStatus(status: number | null) {
  selectedStatus.value = status;
  fetchContents(1);
}

function clearFilters() {
  selectedCategory.value = null;
  selectedTag.value = null;
  selectedStatus.value = null;
  fetchContents(1);
}

async function deleteContent(cid: number) {
  if (deleting.value) return;
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return;
  }
  const confirmed = await confirm({
    title: "删除文章",
    description: "确定要删除这篇文章吗？",
    variant: "destructive",
    confirmText: "确认删除",
    icon: "lucide:trash-2",
  });
  if (confirmed) {
    deleting.value = true;
    try {
      await $fetch(`/api/admin/contents/${cid}`, { method: "DELETE", headers: { [CSRF_HEADER]: csrfToken.value } });
      await fetchContents(pagination.value.page, false);
      toast.success({ message: "文章已删除" });
    } catch (error) {
      console.error("删除失败:", error);
      toast.error({
        message: "删除失败",
        error,
        description: "请稍后重试",
      });
    } finally {
      deleting.value = false;
    }
  }
}

async function batchDelete() {
  if (selectedIds.value.length === 0) {
    toast.error({ message: "请选择要删除的文章" });
    return;
  }

  const confirmed = await confirm({
    title: "批量删除文章",
    description: `确定要删除选中的 ${selectedIds.value.length} 篇文章吗？`,
    variant: "destructive",
    confirmText: "确认删除",
    icon: "lucide:trash-2",
  });
  if (confirmed) {
    if (!csrfToken.value) {
      toast.error({ message: "会话已失效，请刷新页面后重试" });
      return;
    }
    deleting.value = true;
    try {
      const res = await $fetch("/api/admin/contents/batch-delete", {
        method: "POST",
        body: { ids: selectedIds.value, csrfToken: csrfToken.value },
      });
      toast.success({ message: res.message || "批量删除成功" });
      selectedIds.value = [];
      await fetchContents(pagination.value.page, false);
    } catch (error) {
      console.error("批量删除失败:", error);
      toast.error({
        message: "批量删除失败",
        error,
        description: "请稍后重试",
      });
    } finally {
      deleting.value = false;
    }
  }
}

function formatDate(date: string) {
  return new Date(date).toLocaleDateString("zh-CN");
}

function likesCount(cid: number): number {
  return likesCountMap.value[cid] ?? 0;
}

async function loadLikesCounts() {
  try {
    // 走后台接口：公开接口只统计已发布文章，草稿的历史点赞会被过滤成 0；后台接口 no-store
    const res = await $fetch<{ success: boolean; data: Record<string, number> }>("/api/admin/likes/counts");
    if (res.success) likesCountMap.value = res.data;
  } catch (err) {
    console.error("[contents] 加载点赞数失败:", err);
  }
}

async function openLikesDialog(content: AdminContent) {
  likesDialogCid.value = content.cid;
  likesDialogTitle.value = content.title;
  likesDialogOpen.value = true;
  await fetchLikesDialog();
}

async function fetchLikesDialog(page = 1) {
  if (likesDialogCid.value === null) return;
  likesDialogLoading.value = true;
  try {
    const url = `/api/admin/likes/${likesDialogCid.value}?page=${page}`;
    const res = await $fetch<{
      success: boolean;
      data: { items: typeof likesDialogItems.value; pagination: { total: number } };
    }>(url);
    if (res.success) {
      likesDialogItems.value = res.data.items;
      likesDialogTotal.value = res.data.pagination.total;
    }
  } catch (err) {
    console.error("[contents] 加载点赞明细失败:", err);
    toast.error({ message: "加载点赞明细失败" });
  } finally {
    likesDialogLoading.value = false;
  }
}

async function deleteLike(id: number) {
  const confirmed = await confirm({
    title: "删除点赞",
    description: "确认删除这条点赞记录?用于清理刷赞或误操作。",
    variant: "destructive",
    confirmText: "确认删除",
    icon: "lucide:trash-2",
  });
  if (!confirmed) return;
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return;
  }
  likesDialogDeleting.value = id;
  try {
    await $fetch(`/api/admin/likes/${likesDialogCid.value}/${id}`, {
      method: "DELETE",
      headers: { [CSRF_HEADER]: csrfToken.value },
    });
    toast.success({ message: "点赞已删除" });
    // 删除后刷新明细 + 顶上的点赞数 map
    await fetchLikesDialog();
    await loadLikesCounts();
  } catch (err) {
    toast.error({ message: "删除失败", error: err });
  } finally {
    likesDialogDeleting.value = null;
  }
}

function getStatusBadge(status: number) {
  return status === 1 ? { label: "已发布", variant: "default" as const } : { label: "草稿", variant: "secondary" as const };
}

// 文章的分类关系：contentrelations 同时含分类与标签，这里只取分类用于「分类」列展示与预览链接。
function contentCategories(content: AdminContent) {
  return content.contentrelations?.filter(rel => rel.metas.type === "category") ?? [];
}

function editContent(cid: number) {
  router.push(`/admin/contents/edit?cid=${cid}`);
}

function previewContent(content: AdminContent) {
  // 草稿未发布到前台，直接预览会 404。
  if (content.status !== 1) {
    toast.warning({ message: "草稿文章暂不可在前台预览" });
    return;
  }
  // 只取分类 slug（过滤掉标签，避免拼出 /content/<标签slug>/<文章slug> 而 404）。
  const categorySlug = contentCategories(content)[0]?.metas.slug;
  if (!categorySlug) {
    toast.error({ message: "该文章未关联分类，无法生成预览链接" });
    return;
  }
  const contentSlug = content.slug || content.cid;
  window.open(`/content/${categorySlug}/${contentSlug}`, "_blank", "noopener");
}

function createContent() {
  router.push("/admin/contents/edit");
}

function goToPage(page: number) {
  if (page >= 1 && page <= pagination.value.totalPages) {
    fetchContents(page);
  }
}

// 每页条数变了就回第 1 页：旧页码按新条数算可能已越界
watch(pageSize, () => {
  fetchContents(1);
});

onMounted(() => {
  // 获取 CSRF token
  (async () => {
    try {
      const csrfRes = await $fetch<CsrfResponse>(CSRF_TOKEN_ENDPOINT, { credentials: "include" });
      if (csrfRes?.data?.token) csrfToken.value = csrfRes.data.token;
    } catch (error) {
      console.error("获取 CSRF token 失败:", error);
    }
  })();

  fetchCategories();
  fetchTags();
  loadLikesCounts();

  const categoryId = route.query.category ? Number(route.query.category) : null;
  if (categoryId) {
    selectedCategory.value = categoryId;
  }

  const tagId = route.query.tag ? Number(route.query.tag) : null;
  if (tagId) {
    selectedTag.value = tagId;
  }

  // 从 URL 恢复状态筛选（status=0 是有效值「草稿」，需用存在性判断而非真值）
  if (route.query.status !== undefined) {
    const statusFromUrl = Number(route.query.status);
    if (!Number.isNaN(statusFromUrl) && [0, 1].includes(statusFromUrl)) {
      selectedStatus.value = statusFromUrl;
    }
  }

  // 从 URL 读取页码，默认第1页
  const pageFromUrl = Math.max(1, parseInt(route.query.page as string) || 1);
  fetchContents(pageFromUrl, false); // 不更新 URL，避免重复导航
});
</script>

<template>
  <AdminLayout>
    <!-- 点赞管理 dialog：列出单篇文章的所有点赞(分页)+ 单条删除,用于清理刷赞/测试残留 -->
    <Dialog :open="likesDialogOpen" @update:open="likesDialogOpen = $event">
      <DialogContent class="max-w-3xl!">
        <DialogHeader>
          <DialogTitle>点赞明细</DialogTitle>
          <DialogDescription> {{ likesDialogTitle }} · 共 {{ likesDialogTotal }} 个赞 </DialogDescription>
        </DialogHeader>
        <div v-if="likesDialogLoading" class="flex items-center justify-center py-8 text-muted-foreground">
          <Icon name="lucide:loader-2" class="mr-2 size-4 animate-spin" />
          加载中...
        </div>
        <div v-else-if="likesDialogItems.length === 0" class="py-8 text-center text-muted-foreground">暂无点赞</div>
        <Table v-else>
          <TableHeader>
            <TableRow>
              <TableHead class="w-12">ID</TableHead>
              <TableHead>指纹</TableHead>
              <TableHead>IP</TableHead>
              <TableHead>UA</TableHead>
              <TableHead>时间</TableHead>
              <TableHead class="w-20 text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-for="row in likesDialogItems" :key="row.id">
              <TableCell class="font-mono text-xs text-muted-foreground">#{{ row.id }}</TableCell>
              <TableCell class="font-mono text-xs">{{ row.fingerprint.slice(0, 12) }}…</TableCell>
              <TableCell class="font-mono text-xs">{{ row.ip || "-" }}</TableCell>
              <TableCell class="font-mono text-xs text-muted-foreground">{{
                row.user_agent ? row.user_agent.slice(0, 40) + (row.user_agent.length > 40 ? "…" : "") : "-"
              }}</TableCell>
              <TableCell class="text-xs whitespace-nowrap">{{ formatDate(row.create_time) }}</TableCell>
              <TableCell class="text-right">
                <AdminUiButton
                  variant="ghost"
                  size="icon"
                  class="size-7 text-destructive hover:text-destructive"
                  :disabled="likesDialogDeleting === row.id"
                  title="删除"
                  @click="deleteLike(row.id)"
                >
                  <Icon v-if="likesDialogDeleting === row.id" name="lucide:loader-2" class="size-3.5 animate-spin" />
                  <Icon v-else name="lucide:trash-2" class="size-3.5" />
                </AdminUiButton>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <DialogFooter>
          <AdminUiButton variant="outline" @click="likesDialogOpen = false">关闭</AdminUiButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- 页面标题 -->
    <div class="flex items-center justify-between mb-6">
      <div>
        <h2 class="text-2xl font-bold">文章管理</h2>
        <p class="text-sm text-muted-foreground mt-1">管理所有文章内容</p>
      </div>
      <div class="flex items-center gap-2">
        <AdminUiButton v-if="selectedIds.length > 0" variant="destructive" :disabled="deleting" @click="batchDelete">
          <Icon name="lucide:trash-2" class="mr-2 size-4" />
          {{ deleting ? "删除中..." : `删除选中 (${selectedIds.length})` }}
        </AdminUiButton>
        <AdminUiButton @click="createContent">
          <Icon name="lucide:plus" class="mr-2 size-4" />
          新建文章
        </AdminUiButton>
      </div>
    </div>

    <!-- 筛选栏 -->
    <Card class="mb-6">
      <CardContent class="pt-0">
        <div class="flex flex-wrap gap-4">
          <div class="flex items-center gap-2">
            <Label for="category-filter">分类:</Label>
            <ClientOnly>
              <Select
                id="category-filter"
                v-model="selectedCategory"
                @update:model-value="(v: AcceptableValue) => filterByCategory(v == null ? null : Number(v))"
              >
                <SelectTrigger class="w-45">
                  <SelectValue placeholder="全部分类" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem :value="null">全部分类</SelectItem>
                  <SelectItem v-for="category in categories" :key="category.mid ?? category.name" :value="category.mid">
                    {{ category.name }} ({{ category.contentCount }})
                  </SelectItem>
                </SelectContent>
              </Select>
              <template #fallback>
                <div class="w-45 h-9 bg-muted rounded-md animate-pulse" />
              </template>
            </ClientOnly>
          </div>
          <div class="flex items-center gap-2">
            <Label for="tag-filter">标签:</Label>
            <ClientOnly>
              <Select
                id="tag-filter"
                v-model="selectedTag"
                @update:model-value="(v: AcceptableValue) => filterByTag(v == null ? null : Number(v))"
              >
                <SelectTrigger class="w-45">
                  <SelectValue placeholder="全部标签" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem :value="null">全部标签</SelectItem>
                  <SelectItem v-for="tag in tags" :key="tag.mid ?? tag.name" :value="tag.mid">
                    {{ tag.name }} ({{ tag.contentCount }})
                  </SelectItem>
                </SelectContent>
              </Select>
              <template #fallback>
                <div class="w-45 h-9 bg-muted rounded-md animate-pulse" />
              </template>
            </ClientOnly>
          </div>
          <div class="flex items-center gap-2">
            <Label for="status-filter">状态:</Label>
            <ClientOnly>
              <Select
                id="status-filter"
                v-model="selectedStatus"
                @update:model-value="(v: AcceptableValue) => filterByStatus(v == null ? null : Number(v))"
              >
                <SelectTrigger class="w-35">
                  <SelectValue placeholder="全部状态" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="option in statusOptions" :key="option.value ?? option.label" :value="option.value">
                    {{ option.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
              <template #fallback>
                <div class="w-35 h-9 bg-muted rounded-md animate-pulse" />
              </template>
            </ClientOnly>
          </div>
          <AdminUiButton variant="outline" @click="clearFilters">
            <Icon name="lucide:x" class="mr-2 size-4" />
            清除筛选
          </AdminUiButton>
        </div>
      </CardContent>
    </Card>

    <!-- 文章列表 -->
    <Card>
      <!-- 加载状态 - 桌面端表格（与真实表格同构：同列数、无额外内边距,避免加载完成时布局跳动） -->
      <div v-if="loading" class="hidden min-[1175px]:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead class="w-12" />
              <TableHead>标题</TableHead>
              <TableHead>Slug</TableHead>
              <TableHead>分类</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>评论数</TableHead>
              <TableHead>点赞数</TableHead>
              <TableHead>创建时间</TableHead>
              <TableHead class="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-for="i in 10" :key="i">
              <TableCell>
                <div class="size-4 bg-muted rounded animate-pulse" />
              </TableCell>
              <TableCell>
                <div class="h-4 bg-muted rounded w-3/4 min-w-40 animate-pulse" />
              </TableCell>
              <TableCell>
                <div class="h-4 bg-muted rounded w-16 animate-pulse" />
              </TableCell>
              <TableCell>
                <div class="h-6 bg-muted rounded w-12 animate-pulse" />
              </TableCell>
              <TableCell>
                <div class="h-6 bg-muted rounded w-12 animate-pulse" />
              </TableCell>
              <TableCell>
                <div class="h-4 bg-muted rounded w-8 animate-pulse" />
              </TableCell>
              <TableCell>
                <div class="flex items-center gap-1">
                  <div class="size-3.5 bg-muted rounded animate-pulse" />
                  <div class="h-4 bg-muted rounded w-6 animate-pulse" />
                </div>
              </TableCell>
              <TableCell>
                <div class="h-4 bg-muted rounded w-20 animate-pulse" />
              </TableCell>
              <TableCell class="text-right">
                <div class="flex items-center justify-end gap-2">
                  <div class="size-8 bg-muted rounded-lg animate-pulse" />
                  <div class="size-8 bg-muted rounded-lg animate-pulse" />
                  <div class="size-8 bg-muted rounded-lg animate-pulse" />
                </div>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>

      <!-- 数据列表 - 桌面端表格 -->
      <Table v-else class="hidden min-[1175px]:table">
        <TableHeader>
          <TableRow>
            <TableHead class="w-12">
              <Checkbox :model-value="isAllSelected" :indeterminate="isIndeterminate" @update:model-value="toggleSelectAll" />
            </TableHead>
            <TableHead>标题</TableHead>
            <TableHead>Slug</TableHead>
            <TableHead>分类</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>评论数</TableHead>
            <TableHead>点赞数</TableHead>
            <TableHead>创建时间</TableHead>
            <TableHead class="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="content in contents" :key="content.cid" :class="{ 'bg-muted/50': selectedIds.includes(content.cid) }">
            <TableCell>
              <Checkbox :model-value="selectedIds.includes(content.cid)" @update:model-value="toggleSelect(content.cid)" />
            </TableCell>
            <TableCell class="font-medium">{{ content.title }}</TableCell>
            <TableCell class="text-muted-foreground font-mono text-sm">{{ content.slug || "-" }}</TableCell>
            <TableCell>
              <div v-if="contentCategories(content).length > 0" class="flex flex-wrap gap-1">
                <Badge v-for="rel in contentCategories(content)" :key="rel.metas.mid" variant="outline" class="text-xs">
                  {{ rel.metas.name }}
                </Badge>
              </div>
              <span v-else class="text-muted-foreground text-sm">-</span>
            </TableCell>
            <TableCell>
              <Badge :variant="getStatusBadge(content.status).variant">
                {{ getStatusBadge(content.status).label }}
              </Badge>
            </TableCell>
            <TableCell>{{ content.comment_num || 0 }}</TableCell>
            <TableCell>
              <button
                type="button"
                class="inline-flex items-center gap-1 text-sm tabular-nums hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                :class="likesCount(content.cid) > 0 ? 'font-medium' : 'text-muted-foreground'"
                @click="openLikesDialog(content)"
              >
                <Icon name="ri:heart-3-line" class="size-3.5" />
                {{ likesCount(content.cid) }}
              </button>
            </TableCell>
            <TableCell>{{ formatDate(content.create_time) }}</TableCell>
            <TableCell class="text-right">
              <div class="flex items-center justify-end gap-2">
                <AdminUiButton variant="ghost" size="icon" class="size-8" title="预览" @click="previewContent(content)">
                  <Icon name="lucide:eye" class="size-4" />
                </AdminUiButton>
                <AdminUiButton variant="ghost" size="icon" class="size-8" title="编辑" @click="editContent(content.cid)">
                  <Icon name="lucide:pencil" class="size-4" />
                </AdminUiButton>
                <AdminUiButton
                  variant="ghost"
                  size="icon"
                  class="size-8 text-destructive hover:text-destructive"
                  title="删除"
                  @click="deleteContent(content.cid)"
                >
                  <Icon name="lucide:trash-2" class="size-4" />
                </AdminUiButton>
              </div>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>

      <!-- 加载状态 - 移动端卡片 -->
      <div v-if="loading" class="min-[1175px]:hidden space-y-4">
        <div v-for="i in 10" :key="i" class="border rounded-lg p-4 space-y-3">
          <div class="flex items-start gap-3">
            <div class="size-4 bg-muted rounded animate-pulse mt-1 shrink-0" />
            <div class="space-y-2 flex-1 min-w-0">
              <div class="h-5 bg-muted rounded w-3/4 animate-pulse" />
              <div class="h-4 bg-muted rounded w-24 animate-pulse" />
              <div class="flex flex-wrap gap-1">
                <div class="h-5 w-14 bg-muted rounded animate-pulse" />
                <div class="h-5 w-16 bg-muted rounded animate-pulse" />
              </div>
              <div class="flex gap-2">
                <div class="h-5 w-12 bg-muted rounded animate-pulse" />
                <div class="h-5 w-8 bg-muted rounded animate-pulse" />
              </div>
              <div class="h-3 w-20 bg-muted rounded animate-pulse" />
            </div>
          </div>
          <div class="flex items-center justify-end pt-2 border-t gap-1">
            <div class="size-8 bg-muted rounded-lg animate-pulse" />
            <div class="size-8 bg-muted rounded-lg animate-pulse" />
            <div class="size-8 bg-muted rounded-lg animate-pulse" />
          </div>
        </div>
      </div>

      <!-- 数据列表 - 移动端卡片 -->
      <div v-else class="min-[1175px]:hidden space-y-4">
        <!-- 全选和批量操作 -->
        <div v-if="contents.length > 0" class="flex items-center gap-2 pb-2 border-b">
          <Checkbox :model-value="isAllSelected" :indeterminate="isIndeterminate" @update:model-value="toggleSelectAll" />
          <span class="text-sm text-muted-foreground">全选</span>
          <span v-if="selectedIds.length > 0" class="ml-auto text-sm text-muted-foreground"> 已选 {{ selectedIds.length }} 项 </span>
        </div>

        <div
          v-for="content in contents"
          :key="content.cid"
          class="border rounded-lg p-4 space-y-3 transition-colors"
          :class="{ 'bg-muted/50 border-primary': selectedIds.includes(content.cid) }"
        >
          <div class="flex items-start gap-3">
            <Checkbox :model-value="selectedIds.includes(content.cid)" class="mt-1" @update:model-value="toggleSelect(content.cid)" />
            <div class="flex-1 min-w-0">
              <h3 class="font-medium text-base">{{ content.title }}</h3>
              <p class="text-sm text-muted-foreground font-mono mt-1">{{ content.slug || "-" }}</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div v-if="contentCategories(content).length > 0" class="flex flex-wrap gap-1">
              <Badge v-for="rel in contentCategories(content)" :key="rel.metas.mid" variant="outline" class="text-xs">
                {{ rel.metas.name }}
              </Badge>
            </div>
            <Badge :variant="getStatusBadge(content.status).variant">
              {{ getStatusBadge(content.status).label }}
            </Badge>
            <span class="text-sm text-muted-foreground">
              <Icon name="lucide:message-square" class="size-3 inline mr-1" />
              {{ content.comment_num || 0 }}
            </span>
          </div>

          <div class="flex items-center justify-between pt-2 border-t">
            <span class="text-xs text-muted-foreground">{{ formatDate(content.create_time) }}</span>
            <div class="flex items-center gap-1">
              <AdminUiButton variant="ghost" size="icon" class="size-8" title="预览" @click="previewContent(content)">
                <Icon name="lucide:eye" class="size-4" />
              </AdminUiButton>
              <AdminUiButton variant="ghost" size="icon" class="size-8" title="编辑" @click="editContent(content.cid)">
                <Icon name="lucide:pencil" class="size-4" />
              </AdminUiButton>
              <AdminUiButton
                variant="ghost"
                size="icon"
                class="size-8 text-destructive hover:text-destructive"
                title="删除"
                @click="deleteContent(content.cid)"
              >
                <Icon name="lucide:trash-2" class="size-4" />
              </AdminUiButton>
            </div>
          </div>
        </div>
      </div>

      <!-- 空状态 -->
      <div v-if="!loading && contents.length === 0" class="text-center py-12">
        <Icon name="lucide:file-text" class="size-12 text-muted-foreground/30 mx-auto mb-4" />
        <p class="text-muted-foreground">暂无文章</p>
        <AdminUiButton variant="outline" class="mt-4" @click="createContent">
          <Icon name="lucide:plus" class="mr-2 size-4" />
          创建第一篇文章
        </AdminUiButton>
      </div>

      <!-- 分页 - 桌面端 -->
      <div v-if="!loading && pagination.total > 0" class="hidden min-[1175px]:flex items-center justify-between pt-4 pb-2 border-t">
        <div class="flex items-center gap-3">
          <p class="text-sm text-muted-foreground">
            共 {{ pagination.total }} 篇文章，第 {{ pagination.page }} / {{ pagination.totalPages }} 页
          </p>
          <AdminPageSizeSelect v-model="pageSize" />
        </div>
        <div v-if="pagination.totalPages > 1" class="flex items-center gap-2">
          <AdminUiButton variant="outline" size="sm" :disabled="pagination.page <= 1" @click="goToPage(pagination.page - 1)">
            <Icon name="lucide:chevron-left" class="size-4" />
            上一页
          </AdminUiButton>
          <div class="flex items-center gap-1">
            <AdminUiButton
              v-for="(page, pageIndex) in pageRange"
              :key="typeof page === 'number' ? `page-${page}` : `gap-${pageIndex}`"
              :variant="page === pagination.page ? 'default' : 'outline'"
              size="sm"
              :disabled="page === '...'"
              :class="{ 'pointer-events-none': page === '...' }"
              @click="typeof page === 'number' && goToPage(page)"
            >
              {{ page }}
            </AdminUiButton>
          </div>
          <AdminUiButton
            variant="outline"
            size="sm"
            :disabled="pagination.page >= pagination.totalPages"
            @click="goToPage(pagination.page + 1)"
          >
            下一页
            <Icon name="lucide:chevron-right" class="size-4" />
          </AdminUiButton>
        </div>
      </div>

      <!-- 分页 - 移动端 -->
      <div
        v-if="!loading && pagination.total > 0"
        class="min-[1175px]:hidden flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 pb-2 border-t"
      >
        <p class="text-sm text-muted-foreground text-center sm:text-left">
          第 {{ pagination.page }} / {{ pagination.totalPages }} 页，共 {{ pagination.total }} 篇
        </p>
        <div class="flex items-center gap-3">
          <AdminPageSizeSelect v-model="pageSize" />
          <div v-if="pagination.totalPages > 1" class="flex items-center gap-1">
            <AdminUiButton variant="outline" size="sm" :disabled="pagination.page <= 1" @click="goToPage(pagination.page - 1)">
              <Icon name="lucide:chevron-left" class="size-4" />
            </AdminUiButton>
            <span class="text-sm">{{ pagination.page }}</span>
            <AdminUiButton
              variant="outline"
              size="sm"
              :disabled="pagination.page >= pagination.totalPages"
              @click="goToPage(pagination.page + 1)"
            >
              <Icon name="lucide:chevron-right" class="size-4" />
            </AdminUiButton>
          </div>
        </div>
      </div>
    </Card>
  </AdminLayout>
</template>
