<script setup lang="ts">
import type { CsrfResponse } from "~/types/apis/admin/categories";
import type { ContentListItem, TravelItem } from "~/types/components/map";
import { fetchAllAdminContents } from "~/utils/admin-picker";
import { CSRF_TOKEN_ENDPOINT, CSRF_HEADER } from "#shared/constants";

const toast = useToast();
const { confirm } = useConfirm();
const loading = ref(true);
const travels = ref<TravelItem[]>([]);
const contents = ref<ContentListItem[]>([]);
const showAddModal = ref(false);
const showEditModal = ref(false);
const csrfToken = ref("");

const defaultForm = () => ({
  name: "",
  longitude: "",
  latitude: "",
  desc: "",
  cover: "",
  cids: [] as string[],
  sort: "0",
});
const newTravel = ref(defaultForm());
const submitting = ref(false);
const editingTravel = ref<TravelItem | null>(null);
const editTravelForm = ref(defaultForm());
const addContentKeyword = ref("");
const editContentKeyword = ref("");

function filterContents(keyword: string) {
  const q = keyword.trim().toLowerCase();
  if (!q) return contents.value;
  return contents.value.filter(content => {
    const title = String(content.title || "").toLowerCase();
    const cid = String(content.cid || "");
    return title.includes(q) || cid.includes(q);
  });
}

const filteredAddContents = computed(() => filterContents(addContentKeyword.value));
const filteredEditContents = computed(() => filterContents(editContentKeyword.value));

function toggleCid(cids: string[], cid: string, checked: boolean) {
  const idx = cids.indexOf(cid);
  if (checked && idx === -1) cids.push(cid);
  else if (!checked && idx !== -1) cids.splice(idx, 1);
}

function contentTitles(travel: TravelItem) {
  const list = travel.contents ?? [];
  if (!list.length) return "";
  const shown = list
    .slice(0, 2)
    .map(p => p.title)
    .join("、");
  return list.length > 2 ? `${shown} 等${list.length}篇` : shown;
}

async function fetchTravels() {
  loading.value = true;
  try {
    // 获取 CSRF token
    const csrfRes = await $fetch<CsrfResponse>(CSRF_TOKEN_ENDPOINT, { credentials: "include" });
    if (csrfRes?.data?.token) {
      csrfToken.value = csrfRes.data.token;
    }

    travels.value = await $fetch<TravelItem[]>("/api/admin/travels");
  } catch (error) {
    console.error("获取旅行地点失败:", error);
    travels.value = [];
  } finally {
    loading.value = false;
  }
}

async function fetchContents() {
  try {
    contents.value = await fetchAllAdminContents();
  } catch (error) {
    console.error("获取文章列表失败:", error);
    contents.value = [];
  }
}

function validateCoordinates(form: ReturnType<typeof defaultForm>) {
  // 坐标字段经 type=number 输入或地图选择器写入，可能是 number 也可能是 string，统一转字符串再 trim
  const longitude = String(form.longitude ?? "").trim();
  const latitude = String(form.latitude ?? "").trim();

  if (!longitude || !latitude) {
    toast.error({ message: "请填写经纬度" });
    return false;
  }

  const lng = Number(longitude);
  const lat = Number(latitude);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    toast.error({ message: "经纬度格式不正确" });
    return false;
  }

  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
    toast.error({ message: "经纬度范围不正确" });
    return false;
  }

  return true;
}

function buildPayload(form: ReturnType<typeof defaultForm>) {
  // enabled 不在此设定：新建默认启用（addTravel 传 true），编辑保留当前状态（saveEdit 传 editingTravel.enabled），
  // 避免编辑保存时把已禁用的地点静默重新启用
  return {
    name: form.name,
    desc: form.desc,
    cover: form.cover,
    cids: form.cids.map(Number),
    longitude: Number(form.longitude),
    latitude: Number(form.latitude),
    sort: Number(form.sort) || 0,
  };
}

async function addTravel() {
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return;
  }
  if (!newTravel.value.name.trim()) {
    toast.error({ message: "请填写名称" });
    return;
  }
  if (!validateCoordinates(newTravel.value)) {
    return;
  }
  if (submitting.value) return;
  submitting.value = true;
  try {
    await $fetch("/api/admin/travels", {
      method: "POST",
      body: {
        csrfToken: csrfToken.value,
        ...buildPayload(newTravel.value),
        enabled: true,
      },
    });
    newTravel.value = defaultForm();
    addContentKeyword.value = "";
    showAddModal.value = false;
    toast.success({ message: "添加成功" });
    await fetchTravels();
  } catch (error) {
    console.error("添加失败:", error);
    toast.error({
      message: "添加失败",
      error,
      description: "请稍后重试",
    });
  } finally {
    submitting.value = false;
  }
}

function openEditModal(travel: TravelItem) {
  editContentKeyword.value = "";
  editingTravel.value = travel;
  editTravelForm.value = {
    name: travel.name || "",
    longitude: String(travel.longitude ?? ""),
    latitude: String(travel.latitude ?? ""),
    desc: travel.desc || "",
    cover: travel.cover || "",
    cids: (travel.cids ?? []).map((c: number) => String(c)),
    sort: String(travel.sort ?? 0),
  };
  showEditModal.value = true;
}

async function saveEdit() {
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return;
  }
  if (!editingTravel.value) return;
  if (!editTravelForm.value.name.trim()) {
    toast.error({ message: "请填写名称" });
    return;
  }
  if (!validateCoordinates(editTravelForm.value)) {
    return;
  }
  if (submitting.value) return;
  submitting.value = true;
  try {
    await $fetch(`/api/admin/travels/${editingTravel.value.id}`, {
      method: "PUT",
      body: {
        csrfToken: csrfToken.value,
        ...buildPayload(editTravelForm.value),
        enabled: editingTravel.value.enabled,
      },
    });
    showEditModal.value = false;
    toast.success({ message: "更新成功" });
    await fetchTravels();
  } catch (error) {
    console.error("更新失败:", error);
    toast.error({
      message: "更新失败",
      error,
      description: "请稍后重试",
    });
  } finally {
    submitting.value = false;
  }
}

async function toggleEnabled(travel: TravelItem) {
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return;
  }
  try {
    await $fetch(`/api/admin/travels/${travel.id}`, {
      method: "PUT",
      body: {
        csrfToken: csrfToken.value,
        name: travel.name,
        desc: travel.desc,
        cover: travel.cover,
        longitude: travel.longitude,
        latitude: travel.latitude,
        sort: travel.sort,
        enabled: !travel.enabled,
      },
    });
    toast.success({ message: travel.enabled ? "已禁用" : "已启用" });
    await fetchTravels();
  } catch (error) {
    console.error("操作失败:", error);
    toast.error({
      message: "操作失败",
      error,
      description: "请稍后重试",
    });
  }
}

async function deleteTravel(id: number) {
  const confirmed = await confirm({
    title: "删除旅行地点",
    description: "确定要删除这个旅行地点吗？",
    variant: "destructive",
    confirmText: "确认删除",
    icon: "lucide:trash-2",
  });
  if (confirmed) {
    if (!csrfToken.value) {
      toast.error({ message: "会话已失效，请刷新页面后重试" });
      return;
    }
    try {
      await $fetch(`/api/admin/travels/${id}`, {
        method: "DELETE",
        headers: { [CSRF_HEADER]: csrfToken.value },
      });
      toast.success({ message: "删除成功" });
      await fetchTravels();
    } catch (error) {
      console.error("删除失败:", error);
      toast.error({
        message: "删除失败",
        error,
        description: "请稍后重试",
      });
    }
  }
}

function formatCoord(travel: TravelItem) {
  const lng = Number(travel.longitude);
  const lat = Number(travel.latitude);
  if (Number.isNaN(lng) || Number.isNaN(lat)) return "-";
  return `${lng.toFixed(4)}, ${lat.toFixed(4)}`;
}

onMounted(() => {
  fetchTravels();
  fetchContents();
});
</script>

<template>
  <AdminLayout>
    <div class="flex items-center justify-between mb-6">
      <div>
        <h2 class="text-2xl font-bold">旅行地点</h2>
        <p class="text-sm text-muted-foreground mt-1">管理旅行地图上的地点（名称、坐标、关联文章、封面）</p>
      </div>
      <AdminUiButton @click="showAddModal = true">
        <Icon name="lucide:plus" class="mr-2 size-4" />
        添加地点
      </AdminUiButton>
    </div>

    <Card>
      <!-- 加载状态 - 桌面端表格 -->
      <div v-if="loading" class="hidden lg:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead>坐标</TableHead>
              <TableHead>关联文章</TableHead>
              <TableHead>排序</TableHead>
              <TableHead>状态</TableHead>
              <TableHead class="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-for="i in 10" :key="i">
              <TableCell>
                <div class="flex items-center gap-3">
                  <div class="size-8 bg-muted rounded-md animate-pulse shrink-0" />
                  <div class="space-y-1.5">
                    <div class="h-4 bg-muted rounded w-24 animate-pulse" />
                    <div class="h-3 bg-muted rounded w-12 animate-pulse" />
                  </div>
                </div>
              </TableCell>
              <TableCell><div class="h-4 bg-muted rounded w-32 animate-pulse" /></TableCell>
              <TableCell><div class="h-4 bg-muted rounded w-36 animate-pulse" /></TableCell>
              <TableCell><div class="h-4 bg-muted rounded w-10 animate-pulse" /></TableCell>
              <TableCell><div class="h-6 bg-muted rounded w-12 animate-pulse" /></TableCell>
              <TableCell class="text-right">
                <div class="flex items-center justify-end gap-2">
                  <div class="h-8 bg-muted rounded w-12 animate-pulse" />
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
            <TableHead>名称</TableHead>
            <TableHead>坐标</TableHead>
            <TableHead>关联文章</TableHead>
            <TableHead>排序</TableHead>
            <TableHead>状态</TableHead>
            <TableHead class="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="travel in travels" :key="travel.id">
            <TableCell>
              <div class="flex items-center gap-3">
                <div class="size-8 rounded-md bg-muted overflow-hidden shrink-0 flex items-center justify-center">
                  <img v-if="travel.cover" :src="travel.cover" :alt="travel.name" class="w-full h-full object-cover" />
                  <Icon v-else name="lucide:map-pin" class="size-4 text-muted-foreground" />
                </div>
                <div class="flex flex-col">
                  <span class="font-medium">{{ travel.name }}</span>
                  <span class="text-xs text-muted-foreground">ID: {{ travel.id }}</span>
                </div>
              </div>
            </TableCell>
            <TableCell class="text-muted-foreground font-mono text-xs">{{ formatCoord(travel) }}</TableCell>
            <TableCell>
              <span v-if="(travel.contents ?? []).length" class="text-primary truncate block max-w-50" :title="contentTitles(travel)">{{
                contentTitles(travel)
              }}</span>
              <span v-else class="text-muted-foreground">-</span>
            </TableCell>
            <TableCell class="text-muted-foreground">{{ travel.sort ?? 0 }}</TableCell>
            <TableCell>
              <Badge :variant="travel.enabled ? 'default' : 'secondary'">
                {{ travel.enabled ? "启用" : "禁用" }}
              </Badge>
            </TableCell>
            <TableCell class="text-right">
              <div class="flex items-center justify-end gap-2">
                <AdminUiButton variant="outline" size="sm" @click="toggleEnabled(travel)">
                  {{ travel.enabled ? "禁用" : "启用" }}
                </AdminUiButton>
                <AdminUiButton variant="ghost" size="icon" class="size-8" @click="openEditModal(travel)">
                  <Icon name="lucide:pencil" class="size-4" />
                </AdminUiButton>
                <AdminUiButton
                  variant="ghost"
                  size="icon"
                  class="size-8 text-destructive hover:text-destructive"
                  @click="deleteTravel(travel.id)"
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
          <div class="flex items-center gap-3">
            <div class="size-8 bg-muted rounded-md animate-pulse shrink-0" />
            <div class="space-y-1.5 flex-1">
              <div class="h-4 bg-muted rounded w-24 animate-pulse" />
              <div class="h-3 bg-muted rounded w-32 animate-pulse" />
            </div>
            <div class="h-6 w-12 bg-muted rounded animate-pulse shrink-0" />
          </div>
          <div class="h-3 bg-muted rounded w-3/4 animate-pulse" />
          <div class="h-3 bg-muted rounded w-2/3 animate-pulse" />
          <div class="flex items-center justify-end pt-2 border-t gap-2">
            <div class="h-8 w-12 bg-muted rounded animate-pulse" />
            <div class="size-8 bg-muted rounded-lg animate-pulse" />
            <div class="size-8 bg-muted rounded-lg animate-pulse" />
          </div>
        </div>
      </div>

      <!-- 数据列表 - 移动端卡片 -->
      <div v-else class="lg:hidden space-y-4">
        <div v-for="travel in travels" :key="travel.id" class="border rounded-lg p-4 space-y-3">
          <div class="flex items-center gap-3">
            <div class="size-8 rounded-md bg-muted overflow-hidden shrink-0 flex items-center justify-center">
              <img v-if="travel.cover" :src="travel.cover" :alt="travel.name" class="w-full h-full object-cover" />
              <Icon v-else name="lucide:map-pin" class="size-4 text-muted-foreground" />
            </div>
            <div class="flex-1 min-w-0">
              <h3 class="font-medium text-base truncate">{{ travel.name }}</h3>
              <p class="text-xs text-muted-foreground font-mono">{{ formatCoord(travel) }}</p>
            </div>
            <Badge :variant="travel.enabled ? 'default' : 'secondary'" class="text-xs shrink-0">
              {{ travel.enabled ? "启用" : "禁用" }}
            </Badge>
          </div>

          <p v-if="(travel.contents ?? []).length" class="text-sm text-primary truncate">📄 {{ contentTitles(travel) }}</p>
          <p v-if="travel.desc" class="text-sm text-muted-foreground line-clamp-2">{{ travel.desc }}</p>

          <div class="flex items-center justify-end pt-2 border-t gap-1">
            <AdminUiButton variant="outline" size="sm" @click="toggleEnabled(travel)">
              {{ travel.enabled ? "禁用" : "启用" }}
            </AdminUiButton>
            <AdminUiButton variant="ghost" size="icon" class="size-8" @click="openEditModal(travel)">
              <Icon name="lucide:pencil" class="size-4" />
            </AdminUiButton>
            <AdminUiButton
              variant="ghost"
              size="icon"
              class="size-8 text-destructive hover:text-destructive"
              @click="deleteTravel(travel.id)"
            >
              <Icon name="lucide:trash-2" class="size-4" />
            </AdminUiButton>
          </div>
        </div>
      </div>

      <div v-if="travels.length === 0 && !loading" class="text-center py-12">
        <Icon name="lucide:map-pin" class="size-12 text-muted-foreground/30 mx-auto mb-4" />
        <p class="text-muted-foreground">暂无旅行地点</p>
        <AdminUiButton variant="outline" class="mt-4" @click="showAddModal = true">
          <Icon name="lucide:plus" class="mr-2 size-4" />
          添加第一个地点
        </AdminUiButton>
      </div>
    </Card>

    <!-- 添加地点弹窗 -->
    <Dialog v-model:open="showAddModal">
      <DialogContent class="max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 max-w-4xl! sm:p-6">
        <DialogHeader>
          <DialogTitle>添加旅行地点</DialogTitle>
          <DialogDescription>点击地图或拖动标记选择坐标，也可以手动输入。</DialogDescription>
        </DialogHeader>
        <form @submit.prevent="addTravel">
          <div class="space-y-3 py-3 sm:space-y-4 sm:py-4">
            <div class="space-y-2">
              <Label for="travelName">名称</Label>
              <Input id="travelName" v-model="newTravel.name" placeholder="如：沈阳故宫" required />
            </div>
            <div class="grid grid-cols-2 gap-3 max-xs:grid-cols-1">
              <div class="space-y-2">
                <Label for="travelLng">经度</Label>
                <Input id="travelLng" v-model="newTravel.longitude" type="number" step="0.000001" placeholder="116.3974" required />
              </div>
              <div class="space-y-2">
                <Label for="travelLat">纬度</Label>
                <Input id="travelLat" v-model="newTravel.latitude" type="number" step="0.000001" placeholder="39.9092" required />
              </div>
            </div>
            <!-- 地图选点 + 关联文章 左右并排，降低弹窗整体高度 -->
            <div class="grid gap-3 sm:grid-cols-2">
              <div class="space-y-2">
                <Label>地图选点</Label>
                <ClientOnly>
                  <AdminTravelCoordinatePicker v-model:longitude="newTravel.longitude" v-model:latitude="newTravel.latitude" />
                  <template #fallback>
                    <div class="h-48 rounded-md bg-muted animate-pulse sm:h-72" />
                  </template>
                </ClientOnly>
              </div>
              <div class="space-y-2">
                <Label>关联文章</Label>
                <div class="rounded-md border">
                  <div class="border-b p-2">
                    <Input v-model="addContentKeyword" placeholder="搜索文章标题或 ID" class="h-8" />
                  </div>
                  <div class="max-h-44 overflow-y-auto p-2 space-y-1 sm:max-h-64">
                    <div v-if="filteredAddContents.length === 0" class="text-sm text-muted-foreground text-center py-3">未找到相关文章</div>
                    <div v-for="p in filteredAddContents" :key="p.cid" class="flex items-center space-x-2">
                      <Checkbox
                        :id="`add-travel-content-${p.cid}`"
                        :model-value="newTravel.cids.includes(String(p.cid))"
                        @update:model-value="checked => toggleCid(newTravel.cids, String(p.cid), !!checked)"
                      />
                      <Label :for="`add-travel-content-${p.cid}`" class="text-sm font-normal cursor-pointer flex-1 min-w-0">
                        {{ p.title }}
                      </Label>
                    </div>
                  </div>
                </div>
                <p class="text-xs text-muted-foreground">已选 {{ newTravel.cids.length }} 篇，可关联多篇文章</p>
              </div>
            </div>
            <div class="space-y-2">
              <Label for="travelDesc">描述</Label>
              <Textarea id="travelDesc" v-model="newTravel.desc" placeholder="关于这个地方的只言片语" rows="3" />
            </div>
            <div class="grid grid-cols-2 gap-3 max-xs:grid-cols-1">
              <div class="space-y-2">
                <Label for="travelCover">封面图 URL</Label>
                <Input id="travelCover" v-model="newTravel.cover" type="url" placeholder="https://example.com/cover.jpg" />
              </div>
              <div class="space-y-2">
                <Label for="travelSort">排序</Label>
                <Input id="travelSort" v-model="newTravel.sort" type="number" placeholder="0" />
              </div>
            </div>
          </div>
          <DialogFooter>
            <AdminUiButton type="button" variant="outline" @click="showAddModal = false">取消</AdminUiButton>
            <AdminUiButton type="submit">确定</AdminUiButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <!-- 编辑地点弹窗 -->
    <Dialog v-model:open="showEditModal">
      <DialogContent class="max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:max-w-4xl! sm:p-6">
        <DialogHeader>
          <DialogTitle>编辑旅行地点</DialogTitle>
          <DialogDescription>点击地图或拖动标记选择坐标，也可以手动输入。</DialogDescription>
        </DialogHeader>
        <form @submit.prevent="saveEdit">
          <div class="space-y-3 py-3 sm:space-y-4 sm:py-4">
            <div class="space-y-2">
              <Label for="editTravelName">名称</Label>
              <Input id="editTravelName" v-model="editTravelForm.name" placeholder="如：沈阳故宫" required />
            </div>
            <div class="grid grid-cols-2 gap-3 max-xs:grid-cols-1">
              <div class="space-y-2">
                <Label for="editTravelLng">经度</Label>
                <Input
                  id="editTravelLng"
                  v-model="editTravelForm.longitude"
                  type="number"
                  step="0.000001"
                  placeholder="116.3974"
                  required
                />
              </div>
              <div class="space-y-2">
                <Label for="editTravelLat">纬度</Label>
                <Input id="editTravelLat" v-model="editTravelForm.latitude" type="number" step="0.000001" placeholder="39.9092" required />
              </div>
            </div>
            <!-- 地图选点 + 关联文章 左右并排，降低弹窗整体高度 -->
            <div class="grid gap-3 sm:grid-cols-2">
              <div class="space-y-2">
                <Label>地图选点</Label>
                <ClientOnly>
                  <AdminTravelCoordinatePicker v-model:longitude="editTravelForm.longitude" v-model:latitude="editTravelForm.latitude" />
                  <template #fallback>
                    <div class="h-48 rounded-md bg-muted animate-pulse sm:h-72" />
                  </template>
                </ClientOnly>
              </div>
              <div class="space-y-2">
                <Label>关联文章</Label>
                <div class="rounded-md border">
                  <div class="border-b p-2">
                    <Input v-model="editContentKeyword" placeholder="搜索文章标题或 ID" class="h-8" />
                  </div>
                  <div class="max-h-44 overflow-y-auto p-2 space-y-1 sm:max-h-64">
                    <div v-if="filteredEditContents.length === 0" class="text-sm text-muted-foreground text-center py-3">
                      未找到相关文章
                    </div>
                    <div v-for="p in filteredEditContents" :key="p.cid" class="flex items-center space-x-2">
                      <Checkbox
                        :id="`edit-travel-content-${p.cid}`"
                        :model-value="editTravelForm.cids.includes(String(p.cid))"
                        @update:model-value="checked => toggleCid(editTravelForm.cids, String(p.cid), !!checked)"
                      />
                      <Label :for="`edit-travel-content-${p.cid}`" class="text-sm font-normal cursor-pointer flex-1 min-w-0">
                        {{ p.title }}
                      </Label>
                    </div>
                  </div>
                </div>
                <p class="text-xs text-muted-foreground">已选 {{ editTravelForm.cids.length }} 篇，可关联多篇文章</p>
              </div>
            </div>
            <div class="space-y-2">
              <Label for="editTravelDesc">描述</Label>
              <Textarea id="editTravelDesc" v-model="editTravelForm.desc" placeholder="关于这个地方的只言片语" rows="3" />
            </div>
            <div class="grid grid-cols-2 gap-3 max-xs:grid-cols-1">
              <div class="space-y-2">
                <Label for="editTravelCover">封面图 URL</Label>
                <Input id="editTravelCover" v-model="editTravelForm.cover" type="url" placeholder="https://example.com/cover.jpg" />
              </div>
              <div class="space-y-2">
                <Label for="editTravelSort">排序</Label>
                <Input id="editTravelSort" v-model="editTravelForm.sort" type="number" placeholder="0" />
              </div>
            </div>
          </div>
          <DialogFooter>
            <AdminUiButton type="button" variant="outline" @click="showEditModal = false">取消</AdminUiButton>
            <AdminUiButton type="submit">
              <Icon name="lucide:save" class="mr-2 size-4" />
              保存
            </AdminUiButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </AdminLayout>
</template>
