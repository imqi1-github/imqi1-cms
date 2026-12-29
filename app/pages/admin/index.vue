<script setup lang="ts">
import type { PopularContent, RecentComment, RecentContent, SystemInfo } from "~/types/apis/admin";
import type { CsrfResponse } from "~/types/apis/admin/categories";
import type { RealtimeVisitorDetail } from "#shared/realtime";
import { CSRF_TOKEN_ENDPOINT, CSRF_HEADER } from "#shared/constants";

const router = useRouter();
const toast = useToast();
const { confirm } = useConfirm();
const loading = ref(true);
const csrfToken = ref("");
const stats = ref({
  contents: 0,
  comments: 0,
  categories: 0,
  users: 0,
});

const detailedStats = ref({
  contents: {
    total: 0,
    published: 0,
    draft: 0,
    thisMonth: 0,
  },
  pages: {
    total: 0,
  },
  comments: {
    total: 0,
    pending: 0,
    thisMonth: 0,
  },
  categories: {
    total: 0,
  },
  tags: {
    total: 0,
  },
  users: {
    total: 0,
    online: 0,
  },
  likes: {
    total: 0,
    thisMonth: 0,
  },
});

const systemInfo = ref<SystemInfo>({
  nodeVersion: "",
  platform: "",
  architecture: "",
  uptime: "",
  memory: { used: 0, total: 0, unit: "MB" },
  database: { version: "" },
  attachments: { count: 0, totalSize: 0 },
  buildHash: "",
  isDocker: false,
  deploymentType: "native",
});

const recentContents = ref<RecentContent[]>([]);
const recentComments = ref<RecentComment[]>([]);
const popularContents = ref<PopularContent[]>([]);

// 在线访客明细单独轮询：主数据只在挂载时拉一次，在线名单要持续刷新
const realtimeVisitors = ref<RealtimeVisitorDetail[]>([]);
const visitorsLoading = ref(true);
const REALTIME_REFRESH_MS = 15_000;
let realtimeTimer: ReturnType<typeof setInterval> | null = null;
let realtimeErrorLogged = false;

// 统计卡片用 computed：值/徽章/描述随 stats、detailedStats 实时刷新。
// 此前是 setup 顶层常量数组，value 在初始 0 时就被快照冻结，导致附加卡片（页面/草稿数量）永远显示 0。
const statCards = computed(() => [
  {
    title: "文章总数",
    value: stats.value.contents,
    icon: "lucide:file-text",
    description: "全部文章(含草稿)",
    badge: detailedStats.value.contents.thisMonth > 0 ? `本月 +${detailedStats.value.contents.thisMonth}` : "",
  },
  {
    title: "评论总数",
    value: stats.value.comments,
    icon: "lucide:message-square",
    description: "所有评论",
    badge: detailedStats.value.comments.pending > 0 ? `${detailedStats.value.comments.pending} 待审核` : "",
  },
  {
    title: "分类标签",
    value: stats.value.categories,
    icon: "lucide:folder",
    description: `${detailedStats.value.categories.total} 分类 / ${detailedStats.value.tags.total} 标签`,
    badge: "",
  },
  {
    title: "用户数量",
    value: stats.value.users,
    icon: "lucide:users",
    description: "注册用户",
    badge: "",
  },
]);

const additionalStatCards = computed(() => [
  {
    title: "页面数量",
    value: detailedStats.value.pages.total,
    icon: "lucide:file",
    description: "独立页面",
  },
  {
    title: "草稿数量",
    value: detailedStats.value.contents.draft,
    icon: "lucide:file-edit",
    description: "未发布文章",
  },
  {
    title: "点赞总数",
    value: detailedStats.value.likes.total,
    icon: "lucide:heart",
    description: `本月 +${detailedStats.value.likes.thisMonth}`,
  },
]);

async function fetchData() {
  loading.value = true;
  try {
    // 获取 CSRF token（删除文章/评论的 DELETE 请求通过 x-csrf-token 头携带）
    const csrfRes = await $fetch<CsrfResponse>(CSRF_TOKEN_ENDPOINT, { credentials: "include" });
    if (csrfRes?.data?.token) csrfToken.value = csrfRes.data.token;

    const [statsRes, detailedRes, systemRes, contentsRes, commentsRes, popularRes] = await Promise.all([
      $fetch("/api/admin/stats"),
      $fetch("/api/admin/detailed-stats"),
      $fetch<SystemInfo>("/api/admin/system-info"),
      $fetch("/api/admin/recent-contents"),
      $fetch("/api/admin/recent-comments"),
      $fetch("/api/admin/popular-contents"),
    ]);
    stats.value = statsRes;
    detailedStats.value = detailedRes;
    systemInfo.value = systemRes;
    recentContents.value = contentsRes;
    recentComments.value = commentsRes;
    popularContents.value = popularRes;
  } catch (error) {
    console.error("获取数据失败:", error);
  } finally {
    loading.value = false;
  }
}

async function fetchRealtimeVisitors() {
  try {
    const res = await $fetch<{ visitors: RealtimeVisitorDetail[] }>("/api/admin/realtime-visitors");
    realtimeVisitors.value = res.visitors ?? [];
    realtimeErrorLogged = false;
  } catch (error) {
    // 失败保留上一次数据，只报首次，避免每 15s 刷屏
    if (!realtimeErrorLogged) {
      console.error("获取在线访客失败:", error);
      realtimeErrorLogged = true;
    }
  } finally {
    visitorsLoading.value = false;
  }
}

/** 在线时长（首次出现至今） */
function formatOnlineDuration(from: number) {
  const seconds = Math.max(0, Math.floor((Date.now() - from) / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时`;
  return `${Math.floor(hours / 24)} 天 ${hours % 24} 小时`;
}

async function deleteContent(cid: number) {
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
    try {
      await $fetch(`/api/admin/contents/${cid}`, {
        method: "DELETE",
        headers: { [CSRF_HEADER]: csrfToken.value },
      });
      await fetchData();
      toast.success({ message: "文章已删除" });
    } catch {
      toast.error({ message: "删除失败" });
    }
  }
}

async function deleteComment(coid: number) {
  if (!csrfToken.value) {
    toast.error({ message: "会话已失效，请刷新页面后重试" });
    return;
  }
  const confirmed = await confirm({
    title: "删除评论",
    description: "确定要删除这条评论吗？",
    variant: "destructive",
    confirmText: "确认删除",
    icon: "lucide:trash-2",
  });
  if (confirmed) {
    try {
      await $fetch(`/api/admin/comments/${coid}`, {
        method: "DELETE",
        headers: { [CSRF_HEADER]: csrfToken.value },
      });
      await fetchData();
      toast.success({ message: "评论已删除" });
    } catch {
      toast.error({ message: "删除失败" });
    }
  }
}

function editContent(cid: number) {
  router.push(`/admin/contents/edit?cid=${cid}`);
}

function createContent() {
  router.push("/admin/contents/edit");
}

function formatDate(date: string) {
  return new Date(date).toLocaleDateString("zh-CN");
}

function formatDateTime(date: string) {
  return new Date(date).toLocaleString("zh-CN");
}

onMounted(() => {
  fetchData();
  fetchRealtimeVisitors();
  realtimeTimer = setInterval(() => void fetchRealtimeVisitors(), REALTIME_REFRESH_MS);
});

onUnmounted(() => {
  if (realtimeTimer) clearInterval(realtimeTimer);
});
</script>

<template>
  <AdminLayout>
    <!-- 页面标题 -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 sm:mb-6">
      <h2 class="text-xl sm:text-2xl font-bold">仪表盘</h2>
      <Button class="w-full sm:w-auto" @click="createContent">
        <Icon name="lucide:plus" class="mr-2 size-4" />
        新建文章
      </Button>
    </div>

    <!-- 统计卡片骨架屏 -->
    <div v-if="loading" class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
      <Card v-for="i in 4" :key="i">
        <CardContent class="p-4 sm:p-6">
          <div class="flex items-center justify-between gap-3">
            <div class="space-y-2 flex-1">
              <div class="h-4 bg-muted rounded w-20 animate-pulse" />
              <div class="h-9 bg-muted rounded w-16 animate-pulse" />
              <div class="h-3 bg-muted rounded w-24 animate-pulse" />
            </div>
            <div class="size-8 bg-muted rounded-lg animate-pulse shrink-0" />
          </div>
        </CardContent>
      </Card>
    </div>

    <!-- 主要统计卡片 -->
    <div v-else class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
      <Card v-for="card in statCards" :key="card.title" class="hover:shadow-md transition-shadow">
        <CardContent class="p-4 sm:p-6">
          <div class="flex items-center justify-between gap-3">
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between mb-1 gap-2">
                <p class="text-sm text-muted-foreground truncate">{{ card.title }}</p>
                <Badge v-if="card.badge" variant="secondary" class="text-xs shrink-0">{{ card.badge }}</Badge>
              </div>
              <p class="text-2xl sm:text-3xl font-bold mt-1 truncate">{{ card.value }}</p>
              <p class="text-xs text-muted-foreground mt-1 truncate">{{ card.description }}</p>
            </div>
            <Icon :name="card.icon" class="size-8 sm:size-10 text-muted-foreground/30 shrink-0" />
          </div>
        </CardContent>
      </Card>
    </div>

    <!-- 附加统计卡片 -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 mb-6">
      <template v-if="loading">
        <Card v-for="i in 2" :key="`add-${i}`">
          <CardContent class="p-4 sm:p-6">
            <div class="flex items-center justify-between gap-3">
              <div class="space-y-2 flex-1">
                <div class="h-4 bg-muted rounded w-20 animate-pulse" />
                <div class="h-8 bg-muted rounded w-16 animate-pulse" />
                <div class="h-3 bg-muted rounded w-24 animate-pulse" />
              </div>
              <div class="size-8 sm:size-10 bg-muted rounded-lg animate-pulse shrink-0" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent class="p-4 sm:p-6">
            <div class="flex items-center justify-between mb-3">
              <div class="h-4 bg-muted rounded w-20 animate-pulse" />
              <div class="size-4 bg-muted rounded animate-pulse shrink-0" />
            </div>
            <div class="h-6 sm:h-7 bg-muted rounded w-3/4 animate-pulse" />
            <div class="mt-3 pt-3 border-t">
              <div class="flex items-center justify-between gap-2">
                <div class="h-4 bg-muted rounded w-12 animate-pulse" />
                <div class="h-4 bg-muted rounded w-24 animate-pulse" />
              </div>
            </div>
          </CardContent>
        </Card>
      </template>
      <template v-else>
        <Card v-for="card in additionalStatCards" :key="card.title" class="hover:shadow-md transition-shadow">
          <CardContent class="p-4 sm:p-6">
            <div class="flex items-center justify-between gap-3">
              <div class="flex-1 min-w-0">
                <p class="text-sm text-muted-foreground">{{ card.title }}</p>
                <p class="text-2xl sm:text-3xl font-bold mt-1">{{ card.value }}</p>
                <p class="text-xs text-muted-foreground mt-1 truncate">{{ card.description }}</p>
              </div>
              <Icon :name="card.icon" class="size-8 sm:size-10 text-muted-foreground/30 shrink-0" />
            </div>
          </CardContent>
        </Card>

        <!-- 系统信息卡片 -->
        <Card class="hover:shadow-md transition-shadow">
          <CardContent class="p-4 sm:p-6">
            <div class="flex items-center justify-between mb-3">
              <p class="text-sm text-muted-foreground">系统运行时间</p>
              <Icon name="lucide:activity" class="size-4 text-muted-foreground/50 shrink-0" />
            </div>
            <p class="text-base sm:text-lg font-bold truncate">{{ systemInfo.uptime }}</p>
            <div class="mt-3 pt-3 border-t">
              <div class="flex items-center justify-between text-xs gap-2">
                <span class="text-muted-foreground shrink-0">内存使用</span>
                <span class="font-medium truncate"
                  >{{ systemInfo.memory.used }} / {{ systemInfo.memory.total }} {{ systemInfo.memory.unit }}</span
                >
              </div>
            </div>
          </CardContent>
        </Card>
      </template>
    </div>

    <!-- 在线访客 -->
    <Card class="mb-4 sm:mb-6">
      <CardHeader class="space-y-1">
        <CardTitle class="text-lg sm:text-xl">在线访客</CardTitle>
        <CardDescription class="text-sm">当前在线的访客（同一浏览器多标签算一人）</CardDescription>
        <CardAction>
          <div class="flex items-center gap-2">
            <Badge variant="secondary" class="text-xs">{{ realtimeVisitors.length }} 人在线</Badge>
            <Button variant="ghost" size="icon" class="size-8" title="刷新" @click="fetchRealtimeVisitors">
              <Icon name="lucide:refresh-cw" class="size-4" />
            </Button>
          </div>
        </CardAction>
      </CardHeader>
      <CardContent class="pt-0">
        <!-- 加载状态 -->
        <div v-if="visitorsLoading" class="space-y-2">
          <div v-for="i in 3" :key="`visitor-${i}`" class="flex items-center justify-between gap-3 py-2.5">
            <div class="flex-1 space-y-2 min-w-0">
              <div class="h-4 bg-muted rounded w-32 animate-pulse" />
              <div class="h-3 bg-muted rounded w-24 animate-pulse" />
            </div>
            <div class="h-6 bg-muted rounded w-16 animate-pulse shrink-0" />
          </div>
        </div>

        <!-- 访客列表 -->
        <div v-else-if="realtimeVisitors.length > 0">
          <div
            v-for="visitor in realtimeVisitors"
            :key="visitor.visitorId"
            class="flex items-center justify-between gap-3 py-2.5 border-b last:border-0"
          >
            <div class="flex-1 min-w-0">
              <p class="font-mono text-sm truncate" :title="visitor.ip">{{ visitor.ip }}</p>
              <p class="text-xs text-muted-foreground mt-0.5 truncate">
                {{ visitor.city || "未知归属地" }}
                <span v-if="visitor.connections > 1"> · {{ visitor.connections }} 个标签页</span>
              </p>
            </div>
            <Badge variant="outline" class="text-xs shrink-0">在线 {{ formatOnlineDuration(visitor.firstSeen) }}</Badge>
          </div>
        </div>

        <!-- 空状态 -->
        <div v-else class="text-center py-8 sm:py-10">
          <Icon name="lucide:users" class="size-10 sm:size-12 text-muted-foreground/30 mx-auto mb-4" />
          <p class="text-muted-foreground text-sm">当前没有访客在线</p>
        </div>
      </CardContent>
    </Card>

    <!-- 最新文章 -->
    <Card class="mb-4 sm:mb-6">
      <CardHeader class="space-y-1">
        <CardTitle class="text-lg sm:text-xl">最新文章</CardTitle>
        <CardDescription class="text-sm">最近发布的文章列表</CardDescription>
      </CardHeader>
      <CardContent class="pt-0">
        <!-- 加载状态 -->
        <div v-if="loading" class="space-y-4">
          <div v-for="i in 5" :key="i" class="flex items-center justify-between gap-3 py-3 border-b">
            <div class="flex-1 space-y-2 min-w-0">
              <div class="h-4 bg-muted rounded w-3/4 animate-pulse" />
              <div class="h-3 bg-muted rounded w-1/4 animate-pulse" />
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <div class="h-6 bg-muted rounded w-12 animate-pulse" />
              <div class="size-8 bg-muted rounded-lg animate-pulse" />
              <div class="size-8 bg-muted rounded-lg animate-pulse" />
            </div>
          </div>
        </div>

        <!-- 文章列表 -->
        <div v-else-if="recentContents.length > 0">
          <div class="space-y-4">
            <div
              v-for="content in recentContents"
              :key="content.cid"
              class="flex items-center justify-between gap-3 py-3 border-b last:border-0"
            >
              <div class="flex-1 min-w-0">
                <p class="font-medium truncate text-sm">{{ content.title }}</p>
                <p class="text-sm text-muted-foreground">{{ formatDate(content.create_time) }}</p>
              </div>
              <div class="flex items-center gap-1 sm:gap-2 shrink-0">
                <Badge variant="outline" class="text-xs">{{ content.status === 1 ? "已发布" : "草稿" }}</Badge>
                <Button variant="ghost" size="icon" class="size-8" @click="editContent(content.cid)">
                  <Icon name="lucide:pencil" class="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  class="size-8 text-destructive hover:text-destructive"
                  @click="deleteContent(content.cid)"
                >
                  <Icon name="lucide:trash-2" class="size-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>

        <!-- 空状态 -->
        <div v-else class="text-center py-8 sm:py-12">
          <Icon name="lucide:file-text" class="size-10 sm:size-12 text-muted-foreground/30 mx-auto mb-4" />
          <p class="text-muted-foreground text-sm">暂无文章</p>
          <Button variant="outline" class="mt-4" @click="createContent">
            <Icon name="lucide:plus" class="mr-2 size-4" />
            创建第一篇文章
          </Button>
        </div>
      </CardContent>
    </Card>

    <!-- 最新评论和热门文章 -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
      <!-- 最新评论 -->
      <Card>
        <CardHeader class="space-y-1">
          <CardTitle class="text-lg sm:text-xl">最新评论</CardTitle>
          <CardDescription class="text-sm">最近收到的评论</CardDescription>
        </CardHeader>
        <CardContent class="pt-0">
          <!-- 加载状态 -->
          <div v-if="loading" class="space-y-4">
            <div v-for="i in 5" :key="i" class="py-3 border-b last:border-0">
              <div class="flex items-start justify-between gap-2 mb-2">
                <div class="flex items-center gap-2 flex-1 min-w-0">
                  <div class="size-8 rounded-full bg-muted animate-pulse shrink-0" />
                  <div class="space-y-1.5 flex-1 min-w-0">
                    <div class="h-3 bg-muted rounded w-20 animate-pulse" />
                    <div class="h-3 bg-muted rounded w-16 animate-pulse" />
                  </div>
                </div>
                <div class="size-8 bg-muted rounded-lg animate-pulse shrink-0" />
              </div>
              <div class="space-y-1.5">
                <div class="h-3 bg-muted rounded w-full animate-pulse" />
                <div class="h-3 bg-muted rounded w-2/3 animate-pulse" />
              </div>
            </div>
          </div>

          <!-- 评论列表 -->
          <div v-else-if="recentComments.length > 0" class="space-y-4">
            <div v-for="comment in recentComments" :key="comment.coid" class="py-3 border-b last:border-0">
              <div class="flex items-start justify-between gap-2 mb-2">
                <div class="flex-1 min-w-0">
                  <p class="font-medium truncate text-sm">{{ comment.name || "匿名" }}</p>
                  <p class="text-xs text-muted-foreground">{{ formatDateTime(comment.create_time) }}</p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  class="size-8 text-destructive hover:text-destructive shrink-0"
                  @click="deleteComment(comment.coid)"
                >
                  <Icon name="lucide:trash-2" class="size-4" />
                </Button>
              </div>
              <p class="text-sm text-muted-foreground line-clamp-2 mb-2">
                <EmojiParser :content="comment.content" size="sm" />
              </p>
              <div v-if="comment.contents" class="flex items-center gap-1 text-xs text-muted-foreground">
                <Icon name="lucide:file-text" class="size-3 shrink-0" />
                <span class="truncate">{{ comment.contents.title }}</span>
              </div>
            </div>
          </div>

          <!-- 空状态 -->
          <div v-else class="text-center py-8 sm:py-12">
            <Icon name="lucide:message-square" class="size-10 sm:size-12 text-muted-foreground/30 mx-auto mb-4" />
            <p class="text-muted-foreground text-sm">暂无评论</p>
          </div>
        </CardContent>
      </Card>

      <!-- 热门文章 -->
      <Card>
        <CardHeader class="space-y-1">
          <CardTitle class="text-lg sm:text-xl">热门文章</CardTitle>
          <CardDescription class="text-sm">评论最多的文章</CardDescription>
        </CardHeader>
        <CardContent class="pt-0">
          <!-- 加载状态 -->
          <div v-if="loading" class="space-y-4">
            <div v-for="i in 5" :key="i" class="flex items-start gap-3 py-3 border-b last:border-0">
              <div class="size-6 rounded-full bg-muted animate-pulse shrink-0" />
              <div class="flex-1 space-y-2 min-w-0">
                <div class="h-4 bg-muted rounded w-3/4 animate-pulse" />
                <div class="flex items-center gap-2">
                  <div class="h-3 bg-muted rounded w-16 animate-pulse" />
                  <div class="h-3 bg-muted rounded w-12 animate-pulse" />
                </div>
              </div>
            </div>
          </div>

          <!-- 热门文章列表 -->
          <div v-else-if="popularContents.length > 0" class="space-y-4">
            <div v-for="(content, index) in popularContents" :key="content.cid" class="flex items-start gap-3 py-3 border-b last:border-0">
              <div class="shrink-0 w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold text-primary">
                {{ index + 1 }}
              </div>
              <div class="flex-1 min-w-0">
                <p class="font-medium truncate cursor-pointer hover:text-primary text-sm" @click="editContent(content.cid)">
                  {{ content.title }}
                </p>
                <div class="flex items-center flex-wrap gap-2 sm:gap-3 mt-1 text-xs text-muted-foreground">
                  <span class="flex items-center gap-1">
                    <Icon name="lucide:message-circle" class="size-3" />
                    {{ content.commentsCount }} 条评论
                  </span>
                  <span class="flex items-center gap-1">
                    <Icon name="lucide:star" class="size-3" />
                    热门文章
                  </span>
                </div>
              </div>
            </div>
          </div>

          <!-- 空状态 -->
          <div v-else class="text-center py-8 sm:py-12">
            <Icon name="lucide:trending-up" class="size-10 sm:size-12 text-muted-foreground/30 mx-auto mb-4" />
            <p class="text-muted-foreground text-sm">暂无热门文章</p>
          </div>
        </CardContent>
      </Card>
    </div>

    <!-- 系统详细信息 -->
    <Card class="mt-4 sm:mt-6">
      <CardHeader class="space-y-1">
        <CardTitle class="text-lg sm:text-xl">系统信息</CardTitle>
        <CardDescription class="text-sm">服务器和应用程序运行状态</CardDescription>
      </CardHeader>
      <CardContent class="pt-0">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          <template v-if="loading">
            <div v-for="i in 5" :key="i" class="space-y-2 p-3 rounded-lg bg-muted/30">
              <div class="flex items-center gap-2">
                <div class="size-4 bg-muted rounded animate-pulse shrink-0" />
                <div class="h-4 bg-muted rounded w-20 animate-pulse" />
              </div>
              <div class="h-6 bg-muted rounded w-3/4 animate-pulse" />
              <div class="h-3 bg-muted rounded w-1/2 animate-pulse" />
            </div>
          </template>
          <template v-else>
            <!-- Node.js 信息 -->
            <div class="space-y-2 p-3 rounded-lg bg-muted/30">
              <div class="flex items-center gap-2 text-sm font-medium">
                <Icon name="lucide:server" class="size-4 text-muted-foreground shrink-0" />
                <span class="truncate">Node.js 版本</span>
              </div>
              <p class="text-xl sm:text-2xl font-bold truncate">{{ systemInfo.nodeVersion }}</p>
              <div class="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                <span class="truncate">{{ systemInfo.platform }}</span>
                <span class="shrink-0">•</span>
                <span class="truncate">{{ systemInfo.architecture }}</span>
              </div>
            </div>

            <!-- 数据库信息 -->
            <div class="space-y-2 p-3 rounded-lg bg-muted/30">
              <div class="flex items-center gap-2 text-sm font-medium">
                <Icon name="lucide:database" class="size-4 text-muted-foreground shrink-0" />
                <span class="truncate">数据库版本</span>
              </div>
              <p class="text-lg sm:text-xl font-bold truncate">{{ systemInfo.database.version }}</p>
              <p class="text-xs text-muted-foreground">PostgreSQL</p>
            </div>

            <!-- 附件信息 -->
            <div class="space-y-2 p-3 rounded-lg bg-muted/30">
              <div class="flex items-center gap-2 text-sm font-medium">
                <Icon name="lucide:paperclip" class="size-4 text-muted-foreground shrink-0" />
                <span class="truncate">附件统计</span>
              </div>
              <p class="text-xl sm:text-2xl font-bold">{{ systemInfo.attachments.count }}</p>
              <p class="text-xs text-muted-foreground truncate">总大小: {{ formatFileSize(systemInfo.attachments.totalSize) }}</p>
            </div>

            <!-- 构建哈希 -->
            <div class="space-y-2 p-3 rounded-lg bg-muted/30">
              <div class="flex items-center gap-2 text-sm font-medium">
                <Icon name="lucide:git-commit-horizontal" class="size-4 text-muted-foreground shrink-0" />
                <span class="truncate">构建哈希</span>
              </div>
              <p class="text-sm font-mono truncate" :title="systemInfo.buildHash">
                {{ systemInfo.buildHash || "未知" }}
              </p>
              <p class="text-xs text-muted-foreground">当前部署版本</p>
            </div>

            <!-- 部署方式 -->
            <div class="space-y-2 p-3 rounded-lg bg-muted/30">
              <div class="flex items-center gap-2 text-sm font-medium">
                <Icon
                  :name="systemInfo.deploymentType === 'docker' ? 'lucide:container' : 'lucide:box'"
                  class="size-4 text-muted-foreground shrink-0"
                />
                <span class="truncate">部署方式</span>
              </div>
              <p class="text-lg sm:text-xl font-bold truncate">
                {{ systemInfo.deploymentType === "docker" ? "Docker 容器" : "原生部署" }}
              </p>
              <p class="text-xs text-muted-foreground truncate">
                {{ systemInfo.deploymentType === "docker" ? "运行于容器内" : "直接运行于主机" }}
              </p>
            </div>
          </template>
        </div>
      </CardContent>
    </Card>
  </AdminLayout>
</template>
