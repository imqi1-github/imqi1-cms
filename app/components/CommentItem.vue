<script setup lang="ts">
import type { Comment, CommentFormData, ReplyState } from "~/types/components/comment";
import type { CarrierInfo } from "~/types/utils/carrier";

const props = withDefaults(defineProps<{
  comment: Comment;
  contentId: number;
  replyState: ReplyState;
  maxLevel: number;
  currentLevel: number;
  commentInterval: number;
  requireMail: boolean;
  requireLink: boolean;
  formData: CommentFormData;
  /** 是否嵌套在父评论内（回复卡片更紧凑） */
  nested?: boolean;
}>(), {
  nested: false,
});

const emit = defineEmits<{
  (e: "start-reply", comment: Comment): void;
  (e: "cancel-reply" | "comment-submitted"): void;
}>();

const formatDate = (dateString: string | Date) => {
  const date = new Date(dateString);
  const now = new Date();
  const diff = now.getTime() - date.getTime();

  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes}分钟前`;
  if (hours < 24) return `${hours}小时前`;
  if (days < 7) return `${days}天前`;

  return date.toLocaleDateString("zh-CN");
};

const getAvatarLetter = (name: string) => {
  return name?.charAt(0)?.toUpperCase() || "?";
};

const getLinkText = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};

// 头像地址与设备信息均由服务端下发，前端不再接触访客邮箱/原始 UA
const avatarUrl = computed(() => props.comment.avatar || null);

const parsedAgent = computed(() => props.comment.device);

const canReply = computed(() => {
  return props.maxLevel > 0 && props.currentLevel < props.maxLevel;
});

function startReply(comment: Comment) {
  emit("start-reply", comment);
}

function cancelReply() {
  emit("cancel-reply");
}

function handleCommentSubmitted() {
  emit("comment-submitted");
}

// 头像无图时的渐变底色（按 coid 取色，稳定不闪）
const TIMELINE_TONES = [
  "from-blue-500 to-indigo-500",
  "from-rose-400 to-pink-500",
  "from-emerald-400 to-teal-500",
  "from-amber-400 to-orange-500",
];

const timelineTone = computed(() => TIMELINE_TONES[props.comment.coid % TIMELINE_TONES.length]!);

// 归属地运营商 → 品牌图标 + tooltip 名称
const carrier = computed<CarrierInfo | null>(() => resolveCarrier(props.comment.isp));
</script>

<template>
  <li :id="`comment-${comment.coid}`">
    <article
      data-glow
      class="transition-all duration-300"
      :class="
        nested
          ? 'rounded-xl bg-slate-50 p-3 dark:bg-slate-900/80'
          : 'rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60'
      ">
      <header class="flex items-center gap-2.5">
        <span
          class="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-linear-to-br font-bold text-white"
          :class="[timelineTone, nested ? 'size-6 text-[0.65rem]' : 'size-8 text-xs']">
          <img
            v-if="avatarUrl"
            :src="avatarUrl"
            :alt="comment.name"
            class="size-full object-cover"
            loading="lazy" >
          <template v-else>{{ getAvatarLetter(comment.name) }}</template>
        </span>
        <div class="flex min-w-0 flex-1 items-center gap-2">
          <h2
            class="flex min-w-0 items-center gap-1.5 truncate font-serif font-bold text-slate-900 dark:text-slate-100"
            :class="nested ? 'text-sm' : 'text-base'">
            <span class="truncate">{{ comment.name }}</span>
            <span v-if="comment.parent_name" class="shrink-0 text-xs font-normal text-slate-500 dark:text-slate-400">
              回复
              <span class="text-blue-600 dark:text-blue-400">{{ comment.parent_name }}</span>
            </span>
          </h2>
          <a
            v-if="comment.link"
            v-tooltip="comment.link"
            :href="comment.link"
            class="min-w-0 shrink truncate text-xs text-slate-400 transition-colors hover:text-blue-600 dark:text-slate-500 dark:hover:text-blue-400"
            target="_blank"
            rel="noreferrer noopener nofollow">
            {{ getLinkText(comment.link) }}
          </a>
        </div>
      </header>

      <div
        class="font-serif text-slate-700 dark:text-slate-300"
        :class="nested ? 'mt-1.5 text-[0.9rem] leading-6' : 'mt-3 text-[0.95rem] leading-7'">
        <EmojiParser :content="comment.content" size="sm" />
      </div>

      <footer
        class="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.7rem] leading-none text-slate-400"
        :class="nested ? 'mt-2' : 'mt-3 border-t border-dashed border-slate-100 pt-2.5 dark:border-slate-800'">
        <span class="inline-flex items-center gap-1 whitespace-nowrap">
          <Icon name="ri-time-line" class="meta-icon size-3.5 shrink-0" aria-hidden="true" />
          <span class="leading-none">{{ formatDate(comment.create_time) }}</span>
        </span>
        <span v-if="comment.location" class="inline-flex items-center gap-1 whitespace-nowrap">
          <Icon name="ri-map-pin-2-line" class="meta-icon size-3.5 shrink-0" aria-hidden="true" />
          <span class="leading-none">{{ comment.location }}</span>
        </span>
        <!-- 浏览器 / 系统 / 运营商：只显示图标，悬浮看名称 -->
        <span class="inline-flex items-center gap-1.5">
          <Icon
            v-if="parsedAgent.browser || parsedAgent.os"
            v-tooltip="parsedAgent.browser || '未知浏览器'"
            :name="parsedAgent.browserIcon"
            class="meta-icon size-3.5 shrink-0" />
          <Icon
            v-if="parsedAgent.browser || parsedAgent.os"
            v-tooltip="parsedAgent.os || '未知系统'"
            :name="parsedAgent.osIcon"
            class="meta-icon size-3.5 shrink-0" />
          <Icon
            v-else
            v-tooltip="'未知设备'"
            name="ri-computer-line"
            class="meta-icon size-3.5 shrink-0" />
          <Icon
            v-if="carrier"
            v-tooltip="carrier.name"
            :name="carrier.icon"
            class="meta-icon carrier-icon size-3.5 shrink-0" />
        </span>
        <button
          v-if="canReply"
          v-tooltip="'回复'"
          type="button"
          class="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.7rem] leading-none text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/20 dark:hover:text-blue-400"
          @click="startReply(comment)">
          <Icon name="ri-reply-line" class="meta-icon size-3.5 shrink-0" aria-hidden="true" />
          回复
        </button>
      </footer>
    </article>

    <!-- 回复评论框：紧跟在被回复的评论下方，而非排在子评论之后 -->
    <div
      v-if="replyState.isReplying && replyState.targetCommentId === comment.coid" class="my-4">
      <CommentInput
        :form-data="formData"
        :content-id="contentId"
        :is-reply="true"
        :reply-to="replyState.replyTo ?? undefined"
        :comment-interval="commentInterval"
        :require-mail="requireMail"
        :require-link="requireLink"
        @cancel-reply="cancelReply"
        @comment-submitted="handleCommentSubmitted" />
    </div>

    <!-- 子评论：仅顶层评论的回复缩进一级，更深层与回复平级 -->
    <ul
      v-if="comment.children.length > 0"
      :class="nested ? 'mt-2 space-y-2' : 'mt-2.5 ml-6 space-y-2.5'">
      <CommentItem
        v-for="child in comment.children"
        :key="child.coid"
        :comment="child"
        :content-id="contentId"
        :reply-state="replyState"
        :max-level="maxLevel"
        :current-level="currentLevel + 1"
        :comment-interval="commentInterval"
        :require-mail="requireMail"
        :require-link="requireLink"
        :form-data="formData"
        nested
        @start-reply="startReply"
        @cancel-reply="cancelReply"
        @comment-submitted="handleCommentSubmitted" />
    </ul>
  </li>
</template>

<style scoped>
/* 抵消全局 span.iconify 的 0.5px 下移，让图标与文字在信息栏里居中齐平 */
.meta-icon {
  translate: none;
}
/* 运营商品牌图标多为细描边路径，继承 slate-400 会发灰发暗，单独保留更深的颜色 */
.carrier-icon {
  color: rgb(144 161 185);
}
:global(.dark) .carrier-icon {
  color: rgb(148 164 187);
}
/*
  评论高亮框：scrollToComment 给 li 临时加 ring-2/ring-blue-500/ring-offset-2。
  给 li 预留 padding+圆角让 ring 框有留白；负 margin 抵消 padding 避免布局位移。
*/
li[id^="comment-"] {
  transition: all 0.3s ease-in-out;
  border-radius: 0.5rem;
  padding: 0.5rem;
  margin: -0.5rem;
}
</style>
