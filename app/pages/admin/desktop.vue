<script setup lang="ts">
import {
  CSRF_TOKEN_ENDPOINT,
  OWNER_ACTIVITY_MAX_LENGTH,
  OWNER_ACTIVITY_PRESETS,
  OWNER_AGENT_TOKEN_ENV,
  OWNER_STATES,
  OWNER_STATE_LABELS,
  type OwnerState,
} from "#shared/constants";
import type { PublicOwnerStatus } from "#shared/owner";
import type {
  OwnerAdminStatusResponse,
  OwnerAdminStatusUpdateBody,
  OwnerAdminStatusUpdateResponse,
} from "~/types/apis/owner";

definePageMeta({
  title: "桌面助手",
});

const toast = useToast();

// ============ CSRF ============

/** 每次写操作前取新 token：后台常开页面跨过 1h 后旧 token 会 403 */
async function getCsrfToken(): Promise<string | null> {
  try {
    const res = await $fetch<{ code: number; data: { token: string } }>(CSRF_TOKEN_ENDPOINT, {
      credentials: "include",
    });
    return res.data.token;
  } catch (error) {
    toast.error({ message: "获取安全令牌失败", error, description: "请刷新页面后重试" });
    return null;
  }
}

// ============ 站主状态 ============

const statusInfo = ref<OwnerAdminStatusResponse | null>(null);
const statusForm = reactive({
  state: "online" as OwnerState,
  activity: "",
  activitySource: "manual" as "auto" | "manual",
});
const savingStatus = ref(false);

const stateOptions = OWNER_STATES.map(value => ({ value, label: OWNER_STATE_LABELS[value] }));

async function loadStatus() {
  try {
    const res = await $fetch<OwnerAdminStatusResponse>("/api/admin/owner/status");
    statusInfo.value = res;
    statusForm.state = res.status.state;
    statusForm.activity = res.status.activity;
    statusForm.activitySource = res.status.activitySource;
  } catch (error) {
    toast.error({ message: "读取站主状态失败", error });
  }
}

async function saveStatus() {
  if (savingStatus.value) return;
  const token = await getCsrfToken();
  if (!token) return;
  savingStatus.value = true;
  try {
    const body: OwnerAdminStatusUpdateBody = {
      csrfToken: token,
      state: statusForm.state,
      activity: statusForm.activity.trim(),
      activitySource: statusForm.activitySource,
    };
    const res = await $fetch<OwnerAdminStatusUpdateResponse>("/api/admin/owner/status", {
      method: "POST",
      body,
    });
    statusInfo.value = {
      status: res.status,
      agentTokenConfigured: statusInfo.value?.agentTokenConfigured ?? false,
    };
    toast.success({ message: "状态已更新", description: "运行中的桌面助手会在下次心跳后同步" });
  } catch (error) {
    toast.error({ message: "保存失败", error });
  } finally {
    savingStatus.value = false;
  }
}

function applyPreset(preset: string) {
  const parts = statusForm.activity
    .split(" + ")
    .map(part => part.trim())
    .filter(Boolean);
  const index = parts.indexOf(preset);
  if (index >= 0) parts.splice(index, 1);
  else parts.push(preset);
  statusForm.activity = parts.join(" + ");
  statusForm.activitySource = "manual";
}

const statusDotClass = computed(() => {
  const status = statusInfo.value?.status;
  if (!status?.online) return "bg-slate-400";
  if (status.state === "busy") return "bg-amber-500";
  if (status.state === "away") return "bg-slate-400";
  return "bg-emerald-500";
});

function statusText(status: PublicOwnerStatus | null | undefined): string {
  if (!status?.online) return "离线";
  return `${OWNER_STATE_LABELS[status.state]}${status.activity ? ` · ${status.activity}` : ""}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

onMounted(() => {
  void loadStatus();
});
</script>

<template>
  <AdminLayout>
    <div class="mb-6">
      <h2 class="text-2xl font-bold">桌面助手</h2>
      <p class="mt-1 text-sm text-muted-foreground">
        桌面助手定时上报站主状态，访客可在网站左下角看到站主正在做什么。状态保存在服务进程内存里，不新增任何数据表。
      </p>
    </div>

    <div class="grid gap-6 lg:grid-cols-2">
      <!-- 站主状态 -->
      <Card>
        <CardHeader>
          <CardTitle class="flex items-center gap-2 text-base">
            <Icon name="lucide:activity" class="size-4" />
            当前状态
          </CardTitle>
          <CardDescription>
            <span class="inline-flex items-center gap-1.5">
              <span class="size-2 rounded-full" :class="statusDotClass" />
              {{ statusText(statusInfo?.status) }}
            </span>
            <span v-if="statusInfo?.status.lastSeenAt" class="ml-2">
              上次心跳 {{ formatDate(statusInfo.status.lastSeenAt) }}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="space-y-2">
            <Label>状态</Label>
            <Select v-model="statusForm.state">
              <SelectTrigger>
                <SelectValue :placeholder="OWNER_STATE_LABELS[statusForm.state]" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="option in stateOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="space-y-2">
            <Label>在做什么</Label>
            <Input
              v-model="statusForm.activity"
              :maxlength="OWNER_ACTIVITY_MAX_LENGTH"
              placeholder="例如：Coding + Musicing"
              @input="statusForm.activitySource = 'manual'"
            />
            <div class="flex flex-wrap gap-1.5">
              <Button
                v-for="preset in OWNER_ACTIVITY_PRESETS"
                :key="preset"
                variant="outline"
                size="sm"
                class="h-7 px-2 text-xs"
                @click="applyPreset(preset)"
              >
                {{ preset }}
              </Button>
            </div>
            <p class="text-xs text-muted-foreground">
              可多选，用 " + " 连接；桌面助手运行时以其自动识别结果为准，在助手里切换「手动」后这里的手动状态会同步过去。
            </p>
          </div>
          <Button class="w-full" :disabled="savingStatus" @click="saveStatus">
            <Icon v-if="savingStatus" name="lucide:loader-2" class="mr-2 size-4 animate-spin" />
            {{ savingStatus ? "保存中..." : "保存状态" }}
          </Button>
        </CardContent>
      </Card>

      <!-- 接入令牌 -->
      <Card>
        <CardHeader>
          <CardTitle class="flex items-center gap-2 text-base">
            <Icon name="lucide:key-round" class="size-4" />
            接入令牌
          </CardTitle>
          <CardDescription>
            状态：
            <Badge :variant="statusInfo?.agentTokenConfigured ? 'secondary' : 'destructive'">
              {{ statusInfo?.agentTokenConfigured ? "已配置" : "未配置" }}
            </Badge>
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-3 text-sm text-muted-foreground">
          <p>令牌不落库：在服务器 <code>.env</code> 中设置一个长随机串，重启服务后生效。</p>
          <pre class="overflow-x-auto rounded-md bg-muted px-3 py-2 text-xs"><code>{{ OWNER_AGENT_TOKEN_ENV }}=&lt;长随机串&gt;</code></pre>
          <p class="text-xs">
            可用 <code>openssl rand -hex 32</code> 生成。把同一个值填进桌面助手「设置 → 设备令牌」即可。
          </p>
          <p class="text-xs">
            状态只存在进程内存：服务重启后小卡会先显示离线，托盘会在 15 秒内重新心跳恢复，不需要建表或迁移。
          </p>
        </CardContent>
      </Card>

      <!-- 部署说明 -->
      <Card class="lg:col-span-2">
        <CardHeader>
          <CardTitle class="flex items-center gap-2 text-base">
            <Icon name="lucide:terminal" class="size-4" />
            编译与安装
          </CardTitle>
          <CardDescription>桌面助手源码在仓库 <code>desktop/</code> 目录，自行编译运行。</CardDescription>
        </CardHeader>
        <CardContent class="space-y-2 text-sm text-muted-foreground">
          <ol class="list-decimal space-y-1.5 pl-4">
            <li>在服务器 <code>.env</code> 里设置 {{ OWNER_AGENT_TOKEN_ENV }} 并重启服务。</li>
            <li>进入 <code>desktop/</code>：<code>npm install</code>。</li>
            <li>开发运行：<code>npm run dev</code>；打包安装：<code>npm run dist</code>。</li>
            <li>首次启动填写网站地址与令牌，之后可在托盘菜单设置开机自启。</li>
          </ol>
          <p class="pt-1 text-xs">
            更多说明见 <code>desktop/README.md</code>。网站地址默认取当前站点，可在托盘「设置」里修改。
          </p>
        </CardContent>
      </Card>
    </div>
  </AdminLayout>
</template>
