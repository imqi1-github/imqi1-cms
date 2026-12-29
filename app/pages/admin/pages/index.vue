<script setup lang="ts">
import type { AcceptableValue } from "reka-ui";

import type { CsrfResponse } from "~/types/apis/admin/categories";
import type { PageItem, PageListResponse } from "~/types/apis/admin/pages";
import { CSRF_TOKEN_ENDPOINT, CSRF_HEADER } from "#shared/constants";

const router = useRouter();
const route = useRoute();
const toast = useToast();
const { confirm } = useConfirm();
const loading = ref(true);
const pages = ref<PageItem[]>([]);
const selectedStatus = ref<number | null>(null);
const selectedIds = ref<number[]>([]);
const deleting = ref(false);
const fetchSeq = ref(0);
const csrfToken = ref("");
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
  return pages.value.length > 0 && selectedIds.value.length === pages.value.length;
});

const isIndeterminate = computed(() => {
  return selectedIds.value.length > 0 && selectedIds.value.length < pages.value.length;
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
    selectedIds.value = pages.value.map(p => p.cid);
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

async function fetchPages(page: number = 1, updateUrl: boolean = true) {
  page = Math.max(1, page);
  const seq = ++fetchSeq.value;
  loading.value = true;
  selectedIds.value = [];
  try {
    // 获取 CSRF token（删除/批量删除页面通过 x-csrf-token 头或 body 携带）
    const csrfRes = await $fetch<CsrfResponse>(CSRF_TOKEN_ENDPOINT, { credentials: "include" });
    if (csrfRes?.data?.token) csrfToken.value = csrfRes.data.token;

    const params = new URLSearchParams({
      page: page.toString(),
      pageSize: pageSize.value.toString(),
    });

    if (selectedStatus.value !== null) {
      params.append("status", selectedStatus.value.toString());
    }

    const res = await $fetch<PageListResponse>(`/api/admin/pages?${params.toString()}`);
    if (seq !== fetchSeq.value) return;
    pages.value = res.data || [];
    pagination.value = res.pagination || pagination.value;

    // 删除/陈旧 URL 可能让当前页越界返回空：跳到最后一页重取
    if (pages.value.length === 0 && pagination.value.totalPages > 0 && pagination.value.page > pagination.value.totalPages) {
      return fetchPages(pagination.value.totalPages, updateUrl);
    }

    // 同步当前页码/筛选到 URL（page=1 时省略）
    if (updateUrl) {
      const query: Record<string, string> = {};
      if (page > 1) query.page = page.toString();
      if (selectedStatus.value !== null) query.status = selectedStatus.value.toString();
      await router.push({ query });
    }
  } catch (error) {
    if (seq !== fetchSeq.value) return;
    console.error("获取页面失败:", error);
    pages.value = [];
  } finally {
    if (seq === fetchSeq.value) {
      loading.value = false;
    }
  }
}

function filterByStatus(status: number | null) {
  selectedStatus.value = status;
  fetchPages(1);
}

async function deletePage(cid: number) {
  if (deleting.value) return;
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return;
  }
  const confirmed = await confirm({
    title: "删除页面",
    description: "确定要删除这个页面吗？",
    variant: "destructive",
    confirmText: "确认删除",
    icon: "lucide:trash-2",
  });
  if (confirmed) {
    deleting.value = true;
    try {
      await $fetch(`/api/admin/contents/${cid}`, {
        method: "DELETE",
        headers: { [CSRF_HEADER]: csrfToken.value },
      });
      await fetchPages(pagination.value.page, false);
      toast.success({ message: "页面已删除" });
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
    toast.error({ message: "请选择要删除的页面" });
    return;
  }

  const confirmed = await confirm({
    title: "批量删除页面",
    description: `确定要删除选中的 ${selectedIds.value.length} 个页面吗？`,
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
      await fetchPages(pagination.value.page, false);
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

function getStatusBadge(status: number) {
  return status === 1 ? { label: "已发布", variant: "default" as const } : { label: "草稿", variant: "secondary" as const };
}

function editPage(cid: number) {
  router.push(`/admin/pages/edit?cid=${cid}`);
}

function createPage() {
  router.push("/admin/pages/edit");
}

function goToPage(page: number) {
  if (page >= 1 && page <= pagination.value.totalPages) {
    fetchPages(page);
  }
}

// 每页条数变了就回第 1 页：旧页码按新条数算可能已越界
watch(pageSize, () => {
  fetchPages(1);
});

function previewPage(page: PageItem) {
  // 草稿未发布到前台，直接预览会 404
  if (page.status !== 1) {
    toast.warning({ message: "草稿页面暂不可在前台预览" });
    return;
  }
  if (page.slug) {
    window.open(`/${page.slug}`, "_blank", "noopener");
  } else {
    toast.error({ message: "页面未配置 slug" });
  }
}

onMounted(() => {
  // 从 URL 恢复状态筛选（status=0 是有效值「草稿」，用存在性判断而非真值）
  if (route.query.status !== undefined) {
    const statusFromUrl = Number(route.query.status);
    if (!Number.isNaN(statusFromUrl) && [0, 1].includes(statusFromUrl)) {
      selectedStatus.value = statusFromUrl;
    }
  }
  const pageFromUrl = Math.max(1, parseInt(route.query.page as string) || 1);
  fetchPages(pageFromUrl, false); // 不更新 URL，避免重复导航
});
</script>

<template>
  <AdminLayout>
    <!-- 页面标题 -->
    <div class="flex items-center justify-between mb-6">
      <div>
        <h2 class="text-2xl font-bold">页面管理</h2>
        <p class="text-sm text-muted-foreground mt-1">管理独立页面（如关于、留言等）</p>
      </div>
      <div class="flex items-center gap-2">
        <AdminUiButton v-if="selectedIds.length > 0" variant="destructive" :disabled="deleting" @click="batchDelete">
          <Icon name="lucide:trash-2" class="mr-2 size-4" />
          {{ deleting ? "删除中..." : `删除选中 (${selectedIds.length})` }}
        </AdminUiButton>
        <AdminUiButton @click="createPage">
          <Icon name="lucide:plus" class="mr-2 size-4" />
          新建页面
        </AdminUiButton>
      </div>
    </div>

    <!-- 筛选栏 -->
    <Card class="mb-6">
      <CardContent class="pt-0">
        <div class="flex flex-wrap gap-4">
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
        </div>
      </CardContent>
    </Card>

    <!-- 页面列表 -->
    <Card>
      <!-- 加载状态 - 桌面端表格 -->
      <div v-if="loading" class="hidden lg:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead class="w-12" />
              <TableHead>标题</TableHead>
              <TableHead>Slug</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>评论数</TableHead>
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
                <div class="h-4 bg-muted rounded w-3/4 animate-pulse" />
              </TableCell>
              <TableCell>
                <div class="h-4 bg-muted rounded w-16 animate-pulse" />
              </TableCell>
              <TableCell>
                <div class="h-6 bg-muted rounded w-12 animate-pulse" />
              </TableCell>
              <TableCell>
                <div class="h-4 bg-muted rounded w-8 animate-pulse" />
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
      <Table v-else class="hidden lg:table">
        <TableHeader>
          <TableRow>
            <TableHead class="w-12">
              <Checkbox :model-value="isAllSelected" :indeterminate="isIndeterminate" @update:model-value="toggleSelectAll" />
            </TableHead>
            <TableHead>标题</TableHead>
            <TableHead>Slug</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>评论数</TableHead>
            <TableHead>创建时间</TableHead>
            <TableHead class="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="page in pages" :key="page.cid" :class="{ 'bg-muted/50': selectedIds.includes(page.cid) }">
            <TableCell>
              <Checkbox :model-value="selectedIds.includes(page.cid)" @update:model-value="toggleSelect(page.cid)" />
            </TableCell>
            <TableCell class="font-medium">{{ page.title }}</TableCell>
            <TableCell class="text-muted-foreground font-mono text-sm">{{ page.slug || "-" }}</TableCell>
            <TableCell>
              <Badge :variant="getStatusBadge(page.status).variant">
                {{ getStatusBadge(page.status).label }}
              </Badge>
            </TableCell>
            <TableCell>{{ page.comment_num || 0 }}</TableCell>
            <TableCell>{{ formatDate(page.create_time) }}</TableCell>
            <TableCell class="text-right">
              <div class="flex items-center justify-end gap-2">
                <AdminUiButton variant="ghost" size="icon" class="size-8" @click="previewPage(page)">
                  <Icon name="lucide:eye" class="size-4" />
                </AdminUiButton>
                <AdminUiButton variant="ghost" size="icon" class="size-8" @click="editPage(page.cid)">
                  <Icon name="lucide:pencil" class="size-4" />
                </AdminUiButton>
                <AdminUiButton
                  variant="ghost"
                  size="icon"
                  class="size-8 text-destructive hover:text-destructive"
                  @click="deletePage(page.cid)"
                >
                  <Icon name="lucide:trash-2" class="size-4" />
                </AdminUiButton>
              </div>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>

      <!-- 加载状态 - 移动端卡片 -->
      <div v-if="loading" class="lg:hidden space-y-4">
        <div v-for="i in 10" :key="i" class="border rounded-lg p-4 space-y-3">
          <div class="flex items-start gap-3">
            <div class="size-4 bg-muted rounded animate-pulse mt-1 shrink-0" />
            <div class="flex-1 space-y-2 min-w-0">
              <div class="h-5 bg-muted rounded w-3/4 animate-pulse" />
              <div class="h-4 bg-muted rounded w-24 animate-pulse" />
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <div class="h-5 w-12 bg-muted rounded animate-pulse" />
            <div class="h-4 w-8 bg-muted rounded animate-pulse" />
          </div>
          <div class="flex items-center justify-between pt-2 border-t">
            <div class="h-3 w-20 bg-muted rounded animate-pulse" />
            <div class="flex gap-1">
              <div class="size-8 bg-muted rounded-lg animate-pulse" />
              <div class="size-8 bg-muted rounded-lg animate-pulse" />
              <div class="size-8 bg-muted rounded-lg animate-pulse" />
            </div>
          </div>
        </div>
      </div>

      <!-- 数据列表 - 移动端卡片 -->
      <div v-else class="lg:hidden space-y-4">
        <!-- 全选和批量操作 -->
        <div v-if="pages.length > 0" class="flex items-center gap-2 pb-2 border-b">
          <Checkbox :model-value="isAllSelected" :indeterminate="isIndeterminate" @update:model-value="toggleSelectAll" />
          <span class="text-sm text-muted-foreground">全选</span>
          <span v-if="selectedIds.length > 0" class="ml-auto text-sm text-muted-foreground"> 已选 {{ selectedIds.length }} 项 </span>
        </div>

        <!-- 页面卡片列表 -->
        <div
          v-for="page in pages"
          :key="page.cid"
          class="border rounded-lg p-4 space-y-3 transition-colors"
          :class="{ 'bg-muted/50 border-primary': selectedIds.includes(page.cid) }"
        >
          <div class="flex items-start gap-3">
            <Checkbox :model-value="selectedIds.includes(page.cid)" class="mt-1" @update:model-value="toggleSelect(page.cid)" />
            <div class="flex-1 min-w-0">
              <h3 class="font-medium text-base truncate">{{ page.title }}</h3>
              <p class="text-sm text-muted-foreground font-mono mt-1 truncate">{{ page.slug || "-" }}</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <Badge :variant="getStatusBadge(page.status).variant">
              {{ getStatusBadge(page.status).label }}
            </Badge>
            <span class="text-sm text-muted-foreground">
              <Icon name="lucide:message-square" class="size-3 inline mr-1" />
              {{ page.comment_num || 0 }}
            </span>
          </div>

          <div class="flex items-center justify-between pt-2 border-t">
            <span class="text-xs text-muted-foreground">{{ formatDate(page.create_time) }}</span>
            <div class="flex items-center gap-1">
              <AdminUiButton variant="ghost" size="icon" class="size-8" @click="previewPage(page)">
                <Icon name="lucide:eye" class="size-4" />
              </AdminUiButton>
              <AdminUiButton variant="ghost" size="icon" class="size-8" @click="editPage(page.cid)">
                <Icon name="lucide:pencil" class="size-4" />
              </AdminUiButton>
              <AdminUiButton
                variant="ghost"
                size="icon"
                class="size-8 text-destructive hover:text-destructive"
                @click="deletePage(page.cid)"
              >
                <Icon name="lucide:trash-2" class="size-4" />
              </AdminUiButton>
            </div>
          </div>
        </div>
      </div>

      <!-- 空状态 -->
      <div v-if="!loading && pages.length === 0" class="text-center py-12">
        <Icon name="lucide:file-text" class="size-12 text-muted-foreground/30 mx-auto mb-4" />
        <p class="text-muted-foreground">暂无页面</p>
        <AdminUiButton variant="outline" class="mt-4" @click="createPage">
          <Icon name="lucide:plus" class="mr-2 size-4" />
          创建第一个页面
        </AdminUiButton>
      </div>

      <!-- 分页 - 桌面端 -->
      <div v-if="!loading && pagination.total > 0" class="hidden lg:flex items-center justify-between pt-4 pb-2 border-t">
        <div class="flex items-center gap-3">
          <p class="text-sm text-muted-foreground">
            共 {{ pagination.total }} 个页面，第 {{ pagination.page }} / {{ pagination.totalPages }} 页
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
              v-for="page in pageRange"
              :key="page"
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
        class="lg:hidden flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 pb-2 border-t"
      >
        <p class="text-sm text-muted-foreground text-center sm:text-left">
          第 {{ pagination.page }} / {{ pagination.totalPages }} 页，共 {{ pagination.total }} 个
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
