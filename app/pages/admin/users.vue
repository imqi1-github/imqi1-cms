<script setup lang="ts">
import type { CurrentUser, UserDetail } from "~/types/apis/admin/users";
import type { ApiError } from "~/types/error";
import type { TwoFactorStatusResponse, TwoFactorSetupResponse, TrustedDevicesResponse, TrustedDevice } from "~/types/apis/auth";
import { CSRF_HEADER, CSRF_TOKEN_ENDPOINT, DEVICE_NAME_MAX_LENGTH, TOTP_CODE_LENGTH } from "#shared/constants";

const toast = useToast();
const { confirm } = useConfirm();

const loading = ref(true);
const loadError = ref("");
const saving = ref(false);
const user = ref<UserDetail | null>(null);
const csrfToken = ref("");

// 两步验证
const twoFactor = ref<TwoFactorStatusResponse>({ enabled: false, pendingSetup: false });
const twoFASetup = reactive({ secret: "", otpauthUrl: "", qrDataUrl: "" });
const twoFACode = ref("");
const twoFABusy = ref(false);

// 已信任设备（后台可列/撤/改名）
const trustedDevices = ref<TrustedDevice[]>([]);
const devicesBusy = ref<number | null>(null);
const renamingId = ref<number | null>(null);
const editingName = ref("");

// 批量撤回选择
const selectedIds = ref<number[]>([]);
const batchRevoking = ref(false);
const isAllSelected = computed(() => trustedDevices.value.length > 0 && selectedIds.value.length === trustedDevices.value.length);
const isIndeterminate = computed(() => selectedIds.value.length > 0 && selectedIds.value.length < trustedDevices.value.length);

// 表单数据
const formData = ref({
  name: "",
  nickname: "",
  mail: "",
  password: "",
  oldPassword: "",
  avatar: "",
});

// 获取当前账户详情和 CSRF token
async function fetchUser() {
  loading.value = true;
  try {
    // 获取 CSRF token
    const csrfRes = await $fetch(CSRF_TOKEN_ENDPOINT, { credentials: "include" });
    if (csrfRes?.data?.token) {
      csrfToken.value = csrfRes.data.token;
    }

    // 单用户：当前登录账户即要编辑的账户
    const me = await $fetch<CurrentUser>("/api/auth/me");
    const data = await $fetch<UserDetail>(`/api/admin/users/${me.uid}`);
    user.value = data;
    loadError.value = "";
    formData.value = {
      name: data.name,
      nickname: data.nickname || "",
      mail: data.mail,
      password: "",
      oldPassword: "",
      avatar: data.avatar || "",
    };
  } catch (rawError: unknown) {
    const error = rawError as ApiError;
    console.error("获取账户失败:", error);
    loadError.value = error?.data?.message || "加载失败，请稍后重试";
    toast.error({
      message: "获取账户失败",
      error: rawError,
      description: "请稍后重试",
    });
  } finally {
    loading.value = false;
  }
}

// 保存账户
async function saveUser() {
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return;
  }
  saving.value = true;
  try {
    if (!user.value) return;
    await $fetch(`/api/admin/users/${user.value.uid}`, {
      method: "PUT",
      body: {
        csrfToken: csrfToken.value,
        name: formData.value.name,
        nickname: formData.value.nickname || undefined,
        mail: formData.value.mail,
        password: formData.value.password || undefined,
        oldPassword: formData.value.password ? formData.value.oldPassword : undefined,
        avatar: formData.value.avatar || undefined,
      },
    });
    toast.success({ message: "账户更新成功" });
    // 留在本页，刷新数据
    await fetchUser();
  } catch (rawError: unknown) {
    console.error("更新失败:", rawError);
    toast.error({
      message: "更新失败",
      error: rawError,
      description: "请稍后重试",
    });
  } finally {
    saving.value = false;
  }
}

function formatDate(date: string) {
  return new Date(date).toLocaleDateString("zh-CN");
}

// ===== 两步验证 =====
async function fetchTwoFactorStatus() {
  try {
    const res = await $fetch<TwoFactorStatusResponse>("/api/auth/2fa/status");
    twoFactor.value = res;
    if (!res.enabled) {
      // 无启用中的密钥，重置已展示的 setup 状态
      twoFASetup.secret = "";
      twoFASetup.otpauthUrl = "";
      twoFASetup.qrDataUrl = "";
    }
  } catch {
    // 状态获取失败不阻断页面
  }
}

// 开始启用：生成密钥，展示 secret + otpauth 串
async function enable2FA() {
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return;
  }
  twoFABusy.value = true;
  try {
    const res = await $fetch<TwoFactorSetupResponse>("/api/auth/2fa/setup", {
      method: "POST",
      body: { csrfToken: csrfToken.value },
    });
    twoFASetup.secret = res.secret;
    twoFASetup.otpauthUrl = res.otpauthUrl;
    twoFASetup.qrDataUrl = res.qrDataUrl;
    twoFactor.value = { enabled: false, pendingSetup: true };
    twoFACode.value = "";
  } catch (rawError: unknown) {
    toast.error({ message: "启用失败", error: rawError, description: "请稍后重试" });
  } finally {
    twoFABusy.value = false;
  }
}

// 确认启用：用当前动态码验证
async function confirmEnable() {
  if (!/^\d{6}$/.test(twoFACode.value.trim())) {
    toast.error({ message: "请输入 6 位动态验证码" });
    return;
  }
  twoFABusy.value = true;
  try {
    await $fetch("/api/auth/2fa/enable", {
      method: "POST",
      body: { csrfToken: csrfToken.value, code: twoFACode.value.trim() },
    });
    toast.success({ message: "两步验证已启用" });
    twoFACode.value = "";
    await fetchTwoFactorStatus();
  } catch (rawError: unknown) {
    toast.error({ message: "确认失败", error: rawError, description: "请重新输入" });
  } finally {
    twoFABusy.value = false;
  }
}

// 停用：需当前动态码（服务端亦接受账户密码回退）
async function disable2FA() {
  if (!/^\d{6}$/.test(twoFACode.value.trim())) {
    toast.error({ message: "请输入 6 位动态验证码" });
    return;
  }
  twoFABusy.value = true;
  try {
    await $fetch("/api/auth/2fa/disable", {
      method: "POST",
      body: { csrfToken: csrfToken.value, code: twoFACode.value.trim() },
    });
    toast.success({ message: "两步验证已停用" });
    twoFACode.value = "";
    await fetchTwoFactorStatus();
  } catch (rawError: unknown) {
    toast.error({ message: "停用失败", error: rawError, description: "请重新输入" });
  } finally {
    twoFABusy.value = false;
  }
}

function copyText(text: string) {
  navigator.clipboard?.writeText(text).then(
    () => toast.success({ message: "已复制" }),
    () => toast.error({ message: "复制失败" }),
  );
}

// ===== 已信任设备管理 =====
async function fetchTrustedDevices() {
  try {
    const res = await $fetch<TrustedDevicesResponse>("/api/admin/2fa/devices");
    trustedDevices.value = res.devices;
    // 剔除已不存在的选中项（如已单台撤回的），保持勾选态与实际列表一致
    const valid = new Set(res.devices.map(d => d.id));
    selectedIds.value = selectedIds.value.filter(id => valid.has(id));
  } catch {
    // 失败不阻断页面
  }
}

async function revokeDevice(id: number) {
  if (devicesBusy.value != null) return;
  devicesBusy.value = id;
  try {
    await $fetch(`/api/admin/2fa/devices/${id}`, {
      method: "DELETE",
      headers: { [CSRF_HEADER]: csrfToken.value },
    });
    toast.success({ message: "已撤回该设备" });
    await fetchTrustedDevices();
  } catch (rawError: unknown) {
    toast.error({ message: "撤回失败", error: rawError, description: "请稍后重试" });
  } finally {
    devicesBusy.value = null;
  }
}

function toggleSelectAll() {
  if (isAllSelected.value) {
    selectedIds.value = [];
  } else {
    selectedIds.value = trustedDevices.value.map(d => d.id);
  }
}

function toggleSelect(id: number) {
  const index = selectedIds.value.indexOf(id);
  if (index > -1) {
    selectedIds.value.splice(index, 1);
  } else {
    selectedIds.value.push(id);
  }
}

async function batchRevoke() {
  if (selectedIds.value.length === 0) {
    toast.error({ message: "请选择要撤回的设备" });
    return;
  }
  const confirmed = await confirm({
    title: "批量撤回设备",
    description: `确定要撤回选中的 ${selectedIds.value.length} 台设备吗？撤回后这些设备需重新输入动态码验证。`,
    variant: "destructive",
    confirmText: "确认撤回",
    icon: "lucide:trash-2",
  });
  if (!confirmed) return;
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return;
  }
  batchRevoking.value = true;
  try {
    const res = await $fetch("/api/admin/2fa/devices/batch-delete", {
      method: "POST",
      body: { ids: selectedIds.value, csrfToken: csrfToken.value },
    });
    toast.success({ message: `已撤回 ${res.count} 台设备` });
    selectedIds.value = [];
    await fetchTrustedDevices();
  } catch (rawError: unknown) {
    toast.error({ message: "批量撤回失败", error: rawError, description: "请稍后重试" });
  } finally {
    batchRevoking.value = false;
  }
}

function startRename(d: TrustedDevice) {
  editingName.value = d.name || "";
  renamingId.value = d.id;
}

function cancelRename() {
  renamingId.value = null;
  editingName.value = "";
}

async function saveRename() {
  if (renamingId.value == null) return;
  if (devicesBusy.value != null) return;
  const id = renamingId.value;
  const newName = editingName.value.trim() || null;
  devicesBusy.value = id;
  try {
    await $fetch(`/api/admin/2fa/devices/${id}`, {
      method: "PUT",
      body: { csrfToken: csrfToken.value, name: editingName.value.trim() },
    });
    toast.success({ message: "设备名称已更新" });
    renamingId.value = null;
    editingName.value = "";
    // 本地先回填新名，避免 refetch 回来前旧名闪现
    const target = trustedDevices.value.find(d => d.id === id);
    if (target) target.name = newName;
    await fetchTrustedDevices();
  } catch (rawError: unknown) {
    toast.error({ message: "重命名失败", error: rawError, description: "请稍后重试" });
  } finally {
    devicesBusy.value = null;
  }
}

function fmtDeviceTime(iso: string) {
  return new Date(iso).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" });
}

onMounted(() => {
  fetchUser();
  fetchTwoFactorStatus();
  fetchTrustedDevices();
});
</script>

<template>
  <AdminLayout>
    <div class="mb-6">
      <h2 class="text-2xl font-bold">账户设置</h2>
      <p class="text-sm text-muted-foreground mt-1">管理当前账户信息和密码</p>
    </div>

    <Card v-if="!loading && user">
      <form @submit.prevent="saveUser">
        <div class="space-y-6">
          <!-- 头像区域 -->
          <div class="flex items-center gap-6">
            <Avatar class="size-20">
              <AvatarImage v-if="user.avatar" :src="user.avatar" />
              <AvatarFallback class="text-lg">
                {{ user.name?.charAt(0)?.toUpperCase() || "?" }}
              </AvatarFallback>
            </Avatar>
            <div>
              <h3 class="text-lg font-semibold">{{ user.name }}</h3>
              <p class="text-sm text-muted-foreground">用户ID: {{ user.uid }}</p>
              <p class="text-sm text-muted-foreground">注册时间: {{ formatDate(user.create_time) }}</p>
            </div>
          </div>

          <Separator />

          <!-- 表单字段 -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
            <!-- 用户名 -->
            <div class="space-y-2">
              <Label for="userName">用户名 <span class="text-destructive">*</span></Label>
              <Input id="userName" v-model="formData.name" placeholder="用户名" required />
            </div>

            <!-- 昵称 -->
            <div class="space-y-2">
              <Label for="userNickname">昵称</Label>
              <Input id="userNickname" v-model="formData.nickname" placeholder="显示名称" />
              <p class="text-xs text-muted-foreground">留空则使用用户名</p>
            </div>

            <!-- 邮箱 -->
            <div class="space-y-2">
              <Label for="userMail">邮箱 <span class="text-destructive">*</span></Label>
              <Input id="userMail" v-model="formData.mail" type="email" placeholder="邮箱地址" required />
            </div>

            <!-- 头像URL -->
            <div class="space-y-2">
              <Label for="userAvatar">头像 URL</Label>
              <Input id="userAvatar" v-model="formData.avatar" placeholder="头像图片地址" />
              <p class="text-xs text-muted-foreground">留空则使用默认头像</p>
            </div>
          </div>

          <!-- 密码 -->
          <div class="space-y-2">
            <Label for="userPassword">新密码</Label>
            <Input id="userPassword" v-model="formData.password" type="password" placeholder="留空则不修改密码" />
            <p class="text-xs text-muted-foreground">如需修改密码请输入新密码，否则留空</p>
          </div>

          <!-- 当前密码（仅改密时需要，用于确认身份） -->
          <div v-if="formData.password" class="space-y-2">
            <Label for="userOldPassword">当前密码</Label>
            <Input
              id="userOldPassword"
              v-model="formData.oldPassword"
              type="password"
              placeholder="输入当前密码以确认修改"
              autocomplete="current-password"
            />
            <p class="text-xs text-muted-foreground">修改密码需验证当前密码；保存后其它设备上的登录会失效</p>
          </div>

          <Separator />

          <!-- 操作按钮 -->
          <div class="flex justify-end gap-3">
            <AdminUiButton type="submit" :disabled="saving">
              <Icon v-if="saving" name="lucide:loader-2" class="mr-2 size-4 animate-spin" />
              {{ saving ? "保存中..." : "保存" }}
            </AdminUiButton>
          </div>
        </div>
      </form>
    </Card>

    <!-- 加载状态：预览账户资料、表单和安全设置的页面结构，避免只显示居中的 loading 图标。 -->
    <div v-else-if="loading" data-testid="account-settings-skeleton" aria-busy="true" aria-label="正在加载账户设置" class="space-y-6">
      <Card class="p-6 sm:p-8">
        <div class="flex items-center gap-6">
          <div class="size-20 shrink-0 rounded-full bg-muted animate-pulse" />
          <div class="w-full max-w-xs space-y-3">
            <div class="h-6 w-36 rounded bg-muted animate-pulse" />
            <div class="h-4 w-24 rounded bg-muted animate-pulse" />
            <div class="h-4 w-48 rounded bg-muted animate-pulse" />
          </div>
        </div>

        <Separator class="my-6" />

        <div class="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div v-for="i in 4" :key="`account-field-skeleton-${i}`" class="space-y-2">
            <div class="h-4 w-20 rounded bg-muted animate-pulse" />
            <div class="h-10 w-full rounded-md bg-muted animate-pulse" />
            <div v-if="i === 2 || i === 4" class="h-3 w-32 rounded bg-muted animate-pulse" />
          </div>
        </div>

        <div class="mt-6 space-y-2">
          <div class="h-4 w-16 rounded bg-muted animate-pulse" />
          <div class="h-10 w-full rounded-md bg-muted animate-pulse" />
          <div class="h-3 w-56 rounded bg-muted animate-pulse" />
        </div>

        <Separator class="my-6" />

        <div class="flex justify-end">
          <div class="h-10 w-20 rounded-md bg-muted animate-pulse" />
        </div>
      </Card>

      <Card class="p-6 sm:p-8">
        <div class="flex items-center gap-3">
          <div class="size-5 rounded bg-muted animate-pulse" />
          <div class="space-y-2">
            <div class="h-5 w-24 rounded bg-muted animate-pulse" />
            <div class="h-4 w-64 max-w-full rounded bg-muted animate-pulse" />
          </div>
        </div>
        <Separator class="my-4" />
        <div class="space-y-3">
          <div class="h-4 w-3/4 max-w-lg rounded bg-muted animate-pulse" />
          <div class="h-10 w-full max-w-sm rounded-md bg-muted animate-pulse" />
        </div>
      </Card>

      <Card class="p-6 sm:p-8">
        <div class="flex items-center gap-3">
          <div class="size-5 rounded bg-muted animate-pulse" />
          <div class="space-y-2">
            <div class="h-5 w-28 rounded bg-muted animate-pulse" />
            <div class="h-4 w-72 max-w-full rounded bg-muted animate-pulse" />
          </div>
        </div>
        <Separator class="my-4" />
        <div class="space-y-3">
          <div v-for="i in 2" :key="`trusted-device-skeleton-${i}`" class="flex items-center justify-between gap-4 rounded-md border p-3">
            <div class="min-w-0 flex-1 space-y-2">
              <div class="h-4 w-32 rounded bg-muted animate-pulse" />
              <div class="h-3 w-4/5 rounded bg-muted animate-pulse" />
            </div>
            <div class="h-9 w-16 shrink-0 rounded-md bg-muted animate-pulse" />
          </div>
        </div>
      </Card>
    </div>

    <!-- 错误态 -->
    <Card v-else-if="loadError" class="p-12">
      <div class="flex flex-col items-center justify-center gap-4 text-center">
        <Icon name="lucide:circle-alert" class="size-8 text-destructive" />
        <p class="text-muted-foreground">{{ loadError }}</p>
        <AdminUiButton variant="outline" @click="fetchUser">
          <Icon name="lucide:refresh-cw" class="mr-2 size-4" />
          重试
        </AdminUiButton>
      </div>
    </Card>

    <!-- 两步验证 -->
    <Card v-if="!loading && user" class="mt-6">
      <div class="space-y-4">
        <div class="flex items-center gap-3">
          <Icon name="lucide:shield-check" class="size-5 text-primary" />
          <div>
            <h3 class="text-lg font-semibold">两步验证</h3>
            <p class="text-sm text-muted-foreground">用认证器 App 为登录额外加一层保障</p>
          </div>
        </div>

        <Separator />

        <!-- 已启用 -->
        <div v-if="twoFactor.enabled" class="space-y-4">
          <div class="flex items-center gap-2 text-sm">
            <span
              class="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
              >已启用</span
            >
            <span class="text-muted-foreground">登录时除密码外还需认证器动态码</span>
          </div>
          <div class="flex items-end gap-2 max-w-sm">
            <Input v-model="twoFACode" inputmode="numeric" :maxlength="TOTP_CODE_LENGTH" placeholder="输入动态码以停用" class="flex-1" />
            <AdminUiButton variant="destructive" :disabled="twoFABusy" @click="disable2FA">停用</AdminUiButton>
          </div>
          <p class="text-xs text-muted-foreground">若认证器不可用，可改用账户密码停用（服务端支持密码回退）。</p>
        </div>

        <!-- 未启用 -->
        <div v-else class="space-y-4">
          <template v-if="!twoFASetup.secret">
            <p class="text-sm text-muted-foreground">启用后登录需输入认证器 App 的 6 位动态码，可防密码泄露被登入。</p>
            <AdminUiButton :disabled="twoFABusy" @click="enable2FA">
              <Icon v-if="twoFABusy" name="lucide:loader-2" class="mr-2 size-4 animate-spin" />
              启用两步验证
            </AdminUiButton>
          </template>

          <!-- 已生成密钥：引导录入并确认 -->
          <template v-else>
            <div class="space-y-2 text-sm">
              <p>1. 用认证器 App（Google Authenticator / Authy / 1Password）扫码添加，或手动输入下方密钥。</p>
              <div class="flex justify-center py-1">
                <img
                  v-if="twoFASetup.qrDataUrl"
                  :src="twoFASetup.qrDataUrl"
                  alt="两步验证二维码"
                  class="size-44 rounded-md border bg-white p-1"
                />
              </div>
              <div class="space-y-1.5 rounded-md border bg-muted/40 p-3">
                <p class="text-xs text-muted-foreground">密钥（手动输入）</p>
                <div class="flex items-center gap-2">
                  <code class="font-mono text-sm break-all">{{ twoFASetup.secret }}</code>
                  <AdminUiButton variant="ghost" size="sm" @click="copyText(twoFASetup.secret)">复制</AdminUiButton>
                </div>
                <p class="text-xs text-muted-foreground pt-1">或打开链接自动添加：</p>
                <div class="flex items-center gap-2">
                  <code class="font-mono text-xs break-all text-muted-foreground max-w-[90%]">{{ twoFASetup.otpauthUrl }}</code>
                  <AdminUiButton variant="ghost" size="sm" @click="copyText(twoFASetup.otpauthUrl)">复制</AdminUiButton>
                </div>
              </div>
              <p class="pt-1">2. 输入 App 显示的当前动态码，确认后即启用。</p>
              <div class="flex items-end gap-2 max-w-sm">
                <Input v-model="twoFACode" inputmode="numeric" maxlength="6" placeholder="6 位动态码" class="flex-1" />
                <AdminUiButton :disabled="twoFABusy" @click="confirmEnable">确认启用</AdminUiButton>
              </div>
            </div>
          </template>
        </div>
      </div>
    </Card>

    <!-- 已信任设备 -->
    <Card v-if="!loading && user" class="mt-6">
      <div class="space-y-4">
        <div class="flex items-center gap-3">
          <Icon name="lucide:smartphone" class="size-5 text-primary" />
          <div>
            <h3 class="text-lg font-semibold">已信任设备</h3>
            <p class="text-sm text-muted-foreground">勾选「信任此设备」登录的设备；撤回后需重新输动态码</p>
          </div>
        </div>
        <Separator />
        <div v-if="trustedDevices.length > 0" class="flex items-center gap-3">
          <label class="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
            <Checkbox :model-value="isAllSelected" :indeterminate="isIndeterminate" @update:model-value="toggleSelectAll" />
            全选
          </label>
          <AdminUiButton v-if="selectedIds.length > 0" size="sm" variant="destructive" :disabled="batchRevoking" @click="batchRevoke">
            <Icon name="lucide:trash-2" class="mr-1.5 size-4" />
            {{ batchRevoking ? "撤回中..." : `批量撤回 (${selectedIds.length})` }}
          </AdminUiButton>
        </div>
        <p v-if="trustedDevices.length === 0" class="text-sm text-muted-foreground">暂无已信任的设备</p>
        <ul v-else class="space-y-3">
          <li v-for="d in trustedDevices" :key="d.id" class="flex items-center justify-between gap-4 rounded-md border p-3">
            <div class="flex min-w-0 flex-1 items-start gap-3">
              <Checkbox :model-value="selectedIds.includes(d.id)" class="mt-1" @update:model-value="toggleSelect(d.id)" />
              <div class="min-w-0 flex-1 space-y-0.5">
                <template v-if="renamingId === d.id">
                  <div class="flex items-center gap-2">
                    <Input
                      v-model="editingName"
                      :maxlength="DEVICE_NAME_MAX_LENGTH"
                      placeholder="设备名称"
                      class="h-8 flex-1"
                      @keyup.enter="saveRename"
                    />
                    <AdminUiButton size="sm" :disabled="devicesBusy != null" @click="saveRename">
                      {{ devicesBusy === d.id ? "保存中..." : "保存" }}
                    </AdminUiButton>
                    <AdminUiButton size="sm" variant="ghost" :disabled="devicesBusy != null" @click="cancelRename"> 取消 </AdminUiButton>
                  </div>
                </template>
                <template v-else>
                  <div class="flex items-center gap-1.5">
                    <p class="truncate text-sm font-medium" :title="d.name || ''">{{ d.name || "未知设备" }}</p>
                    <AdminUiButton
                      size="sm"
                      variant="ghost"
                      class="h-6 px-2 text-muted-foreground"
                      :disabled="devicesBusy != null"
                      title="重命名"
                      @click="startRename(d)"
                    >
                      <Icon name="lucide:pencil" class="size-3.5" />
                    </AdminUiButton>
                  </div>
                </template>
                <p class="text-xs text-muted-foreground">
                  IP {{ d.ip || "-" }}<template v-if="d.location"> · {{ d.location }}</template
                  ><template v-if="d.isp"> · {{ d.isp }}</template> · 最近登录 {{ fmtDeviceTime(d.lastUsedAt) }} · 到期
                  {{ fmtDeviceTime(d.expiresAt) }}
                </p>
              </div>
            </div>
            <AdminUiButton size="sm" variant="destructive" :disabled="devicesBusy != null" @click="revokeDevice(d.id)">
              {{ devicesBusy === d.id ? "撤回中..." : "撤回" }}
            </AdminUiButton>
          </li>
        </ul>
      </div>
    </Card>
  </AdminLayout>
</template>
