import { usePlayerManager } from "./usePlayerManager";

import { MUSIC_MAX_VOLUME } from "#shared/constants";
import type { Song } from "~/types/composables/song";

// ===== 模块级：仅客户端使用的单例资源 =====
// 这些不参与 SSR 渲染（SSR 期间从不被读取或修改），可安全放在模块顶层：
// - audio 仅在客户端 createAudio 中 new Audio() 创建，服务端恒为 null
// - isInitialized / playerId 仅在客户端 initPlayer / 事件回调中使用

// Audio 实例（全局唯一，仅客户端）
let audio: HTMLAudioElement | null = null;

// 初始化标志（客户端单例守卫，防止重复初始化）
let isInitialized = false;
// 卸载标志：initPlayer 的 `await $fetch` 期间组件卸载则放弃后续写入/建 Audio，避免异步后残留
let isDisposed = false;

// 播放器实例 ID（用于播放器管理器）
const playerId = `footer-${Date.now()}-${Math.random()}`;

// <audio> 的事件处理器必须全进程唯一：
// 两处 useAudioPlayer() 各自闭包一份 handler，而监听器挂在同一个 <audio> 上，
// removeEventListener 按函数引用摘除 —— 另一份闭包挂的监听摘不掉，
// 旧元素的 pause 事件仍会打到那份闭包，把 isPlaying 打回 false、shouldAutoPlay 清零，
// 表现为「媒体控制切歌后新曲不播、胶囊点不动」。
type AudioHandlers = {
  updateProgress: () => void;
  handleSongEnd: () => void;
  handleSongError: () => void;
  handleSongStalled: () => void;
  handleCanPlayThrough: () => void;
  handlePlaying: () => void;
  handlePause: () => void;
};
let audioHandlers: AudioHandlers | null = null;

// 歌单 API 拉取闸门失败计数（内存、非持久）：只在 initPlayer 的 meting 请求失败时累加、成功即清零。
// 不写 localStorage——瞬时失败不再永久弃用播放器，刷新页面自动重试（自动复位）。
// 单首播放失败/网络卡顿走独立的会话内计数 playbackFailureCount（见 handleSongProblem），两者完全隔离。
const METING_MAX_FAILURE_COUNT = 3;
let metingFailureCount = 0;

// 单首播放失败/卡顿的会话内计数上限：达到后停用整个播放器（隐藏胶囊）；成功播放即清零，刷新自动重试。
const PLAYBACK_MAX_FAILURE_COUNT = 5;

// 胶囊没有音量控件，固定按音量上限的一半播放
const FOOTER_VOLUME_RATIO = 0.5;

// 获取失败次数
function getFailureCount(): number {
  return metingFailureCount;
}

// 增加失败次数
function incrementFailureCount(): number {
  metingFailureCount += 1;
  return metingFailureCount;
}

// 重置失败次数
function resetFailureCount() {
  metingFailureCount = 0;
}

// 获取播放器管理器
function getPlayerManager() {
  if (import.meta.client) {
    return usePlayerManager();
  }
  return null;
}

// ===== Media Session：浏览器菜单栏 / 系统媒体控制 =====
// 不接 Media Session 时，浏览器只把 <audio> 当成匿名音频：控制面板里没有歌名，也没有上一首/下一首。
// 这里用能力检测而非 import.meta.client：MediaSession 本就只存在于浏览器，
// SSR（Node 的 globalThis.navigator 也不含 mediaSession）天然走空分支，同时单测能直接覆盖。
function getMediaSession(): MediaSession | null {
  if (typeof navigator === "undefined") return null;
  if (!("mediaSession" in navigator)) return null;
  return navigator.mediaSession;
}

// 把当前歌曲同步到 Media Session（歌名/歌手/封面）
function syncMediaMetadata(song: Song | null) {
  const session = getMediaSession();
  if (!session) return;

  if (!song) {
    session.metadata = null;
    return;
  }

  session.metadata = new MediaMetadata({
    title: song.name || "未知歌曲",
    artist: song.artist || "",
    album: "imqi1 页脚音乐",
    artwork: song.pic ? [{ src: song.pic, sizes: "512x512", type: "image/jpeg" }] : [],
  });
}

// 播放状态同步到 Media Session（影响控制面板上的播放/暂停图标）
function syncPlaybackState(state: "playing" | "paused" | "none") {
  const session = getMediaSession();
  if (!session) return;
  session.playbackState = state;
}

// 页面是否处于后台（不可见）：Alt+Tab 切到别的应用 / 窗口被遮挡 / 最小化时为 true。
// 浏览器在不可见页面会挂起媒体加载，<audio> 随即抛 stalled —— 那是浏览器行为不是网络故障，
// 不能当失败处理（详见 handleSongStalled）。
function isPageHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

// ===== Composable：SSR 安全的共享状态 + 操作方法 =====
// 用 useState 替代模块级 ref：服务端按请求隔离，客户端跨组件单例共享，
// 避免 SSR 时多个请求共享同一份模块级 ref 导致串号。
export function useAudioPlayer() {
  // 共享响应式状态（SSR 安全）
  const playlist = useState<Song[]>("audio:playlist", () => []);
  const currentSong = useState<Song | null>("audio:currentSong", () => null);
  const isPlaying = useState<boolean>("audio:isPlaying", () => false);
  const isLoaded = useState<boolean>("audio:isLoaded", () => false);
  // 播放器是否已被停用（连续失败达到上限）。停用后隐藏胶囊与加载占位，避免「加载中」与「隐藏」逻辑冲突。
  const isDisabled = useState<boolean>("audio:isDisabled", () => false);
  const progress = useState<number>("audio:progress", () => 0);
  const shouldAutoPlay = useState<boolean>("audio:shouldAutoPlay", () => false);
  // 已播放过的歌（索引，按播放先后排列）＝ 随机不重复的依据
  const playedIndices = useState<number[]>("audio:playedIndices", () => []);
  // 当前歌曲在 playedIndices 中的位置：上一首/下一首靠它前后移动
  const playPosition = useState<number>("audio:playPosition", () => -1);
  // 会话内播放失败/卡顿计数（响应式，供胶囊 UI 展示「重试 X/5」）：成功播放清零，达到上限停用播放器。
  const playbackFailureCount = useState<number>("audio:playbackFailureCount", () => 0);

  // 随机挑一首没播过的；一轮播完则重置记录重新开始（保持随机 + 不重复）
  function pickRandomUnplayedIndex(): number | null {
    if (playlist.value.length === 0) return null;

    // 如果所有歌曲都播放过了，重置记录
    if (playedIndices.value.length >= playlist.value.length) {
      playedIndices.value = [];
      playPosition.value = -1;
    }

    // 从未播放的歌曲中随机选择
    const played = new Set(playedIndices.value);
    const availableIndices = playlist.value.map((_, index) => index).filter(index => !played.has(index));

    const randomIndex = availableIndices[Math.floor(Math.random() * availableIndices.length)];
    if (randomIndex === undefined) return null;

    playedIndices.value.push(randomIndex);

    return randomIndex;
  }

  // 注册 Media Session 动作：播放/暂停/上一首/下一首
  function setupMediaSessionHandlers() {
    const session = getMediaSession();
    if (!session) return;

    const bind = (action: MediaSessionAction, handler: () => void) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // 浏览器不支持该动作（如部分实现没有 previoustrack）→ 跳过
      }
    };

    // 页面不可见或窗口失焦时，忽略系统媒体控制派发/重放的 play/pause：
    // Chrome 在焦点切换时（Alt+Tab 切到别的应用、窗口被遮挡/最小化）会向媒体会话派发 pause|play，
    // 而一旦注册了 handler 就由页面接管（覆盖浏览器默认行为）——照常响应会让「切出浏览器」直接停掉
    // 音乐，或把用户主动暂停的歌又放起来。后台期间播放状态保持不变，回前台后再由系统/用户决定。
    const ignoreWhenAway = () => isPageHidden() || !document.hasFocus();

    bind("play", () => {
      if (ignoreWhenAway()) return;
      play();
    });
    bind("pause", () => {
      if (ignoreWhenAway()) return;
      pause();
    });
    bind("nexttrack", () => playNext());
    bind("previoustrack", () => playPrevious());
  }

  // 事件处理函数（同一闭包内引用稳定，供 add/removeEventListener 配对使用）
  const updateProgress = () => {
    if (!audio) return;
    const duration = audio.duration || 0;
    const currentTime = audio.currentTime || 0;
    progress.value = duration > 0 ? (currentTime / duration) * 100 : 0;
  };

  // 连续失败达到上限：停止切歌、隐藏胶囊、暂停音频。
  // 播放卡顿/失败多为瞬时网络问题，故重置计数——刷新后自动重试，
  // 且不污染 initPlayer 的「歌单 API 拉取闸门」（该闸门只对真正的 API 失败持久生效）。
  function disablePlayer(reason: string) {
    console.warn(`${reason}，本次停用页脚音乐，刷新页面后将自动重试`);
    isDisabled.value = true;
    shouldAutoPlay.value = false;
    isPlaying.value = false;
    currentSong.value = null;
    isLoaded.value = false;
    syncMediaMetadata(null);
    syncPlaybackState("none");
    if (audio) {
      audio.pause();
      detachAudioListeners(audio);
      audio.removeEventListener("canplay", playWhenReady);
      audio = null; // 释放单例引用，避免已停用实例仍挂事件/被 `canplay` 残留回调复活
    }
    playbackFailureCount.value = 0; // 会话内计数归零；刷新页面即自动重试（见文件头注释）
  }

  const handleSongEnd = () => {
    shouldAutoPlay.value = true;
    playNext(true);
  };

  // error 与 stalled 处理逻辑一致，仅文案不同，合并为单一实现避免重复维护。
  // 两者都累加会话内计数 playbackFailureCount：达到 PLAYBACK_MAX_FAILURE_COUNT 即停用（隐藏胶囊）。
  function handleSongProblem(reason: string, disableReason: string) {
    console.warn(reason);
    playbackFailureCount.value += 1;
    console.warn(`第 ${playbackFailureCount.value}/${PLAYBACK_MAX_FAILURE_COUNT} 次失败`);
    if (playbackFailureCount.value >= PLAYBACK_MAX_FAILURE_COUNT) {
      disablePlayer(`${disableReason} ${playbackFailureCount.value} 次`);
      return;
    }
    shouldAutoPlay.value = isPlaying.value;
    playNext(isPlaying.value);
  }

  const handleSongError = () => handleSongProblem("歌曲加载失败，切换下一首", "歌曲连续加载失败");
  // stalled 是瞬时网络缓冲（seek/起播/弱网）：虽非硬失败，但连环卡顿同样意味着播放不畅，
  // 故同样累加计数、达到上限停用，不再无限切下一首（原先只轻量切歌、无次数上限）。
  //
  // 例外：页面切到后台（Alt+Tab / 被遮挡 / 最小化）时浏览器会挂起媒体加载，<audio> 必然抛 stalled。
  // 那是浏览器行为而非网络故障，照常处理会连锁切歌——每次切歌 createAudio 都会 pause 掉正在放的
  // 那首（用户听到的就是「音乐自动暂停」），攒够 5 次后整个页脚音乐还被停用、胶囊消失。
  // 故隐藏期间一律忽略 stalled：不切歌、不计数、不停用；页面回到前台后浏览器自行续传续播，
  // 与 QQ 音乐等网页播放器的后台播放行为一致。
  const handleSongStalled = () => {
    if (isPageHidden()) return;
    handleSongProblem("网络卡顿，切换下一首", "网络连续卡顿");
  };

  const handleCanPlayThrough = () => {
    if (shouldAutoPlay.value && audio) {
      audio.play().catch(err => {
        console.error("播放失败:", err);
      });
    }
  };

  const handlePlaying = () => {
    isPlaying.value = true;
    shouldAutoPlay.value = false;
    syncPlaybackState("playing");

    // 成功播放，清零会话内播放失败计数；不动歌单 API 闸门，偶发卡顿不冤枉累积
    playbackFailureCount.value = 0;

    // 通知播放器管理器，暂停其他所有播放器
    const manager = getPlayerManager();
    if (manager) {
      manager.notifyPlay("footer", playerId);
    }
  };

  const handlePause = () => {
    isPlaying.value = false;
    shouldAutoPlay.value = false;
    syncPlaybackState("paused");
  };

  // canplay 一次性监听 —— 保存引用以便 cleanup 时移除，避免 teardown 时仍在加载导致卸载后 audio.play()
  const playWhenReady = () => {
    if (shouldAutoPlay.value && audio) {
      audio.play().catch(err => {
        console.error("自动播放下一首失败:", err);
      });
    }
    audio?.removeEventListener("canplay", playWhenReady);
  };

  // 统一挂载/卸载 audio 事件，避免 createAudio 与 cleanup 各维护一份相同的监听列表
  function attachAudioListeners(el: HTMLAudioElement) {
    const h = ensureAudioHandlers();
    el.addEventListener("timeupdate", h.updateProgress);
    el.addEventListener("ended", h.handleSongEnd);
    el.addEventListener("error", h.handleSongError);
    el.addEventListener("stalled", h.handleSongStalled);
    el.addEventListener("canplaythrough", h.handleCanPlayThrough);
    el.addEventListener("playing", h.handlePlaying);
    el.addEventListener("pause", h.handlePause);
  }

  function detachAudioListeners(el: HTMLAudioElement) {
    const h = ensureAudioHandlers();
    el.removeEventListener("timeupdate", h.updateProgress);
    el.removeEventListener("ended", h.handleSongEnd);
    el.removeEventListener("error", h.handleSongError);
    el.removeEventListener("stalled", h.handleSongStalled);
    el.removeEventListener("canplaythrough", h.handleCanPlayThrough);
    el.removeEventListener("playing", h.handlePlaying);
    el.removeEventListener("pause", h.handlePause);
  }

  // 首个客户端实例创建一次，之后所有实例复用同一份函数引用（attach/detach 才能对称）
  function ensureAudioHandlers(): AudioHandlers {
    audioHandlers ??= {
      updateProgress,
      handleSongEnd,
      handleSongError,
      handleSongStalled,
      handleCanPlayThrough,
      handlePlaying,
      handlePause,
    };
    return audioHandlers;
  }

  // 创建 Audio 实例
  function createAudio(song: Song) {
    // 销毁旧的实例
    if (audio) {
      audio.pause();
      detachAudioListeners(audio);
    }

    // 创建新实例
    audio = new Audio(song.url);
    // 未点播放前不预载：整首 MP3 数 MB，访客多数不会点播放
    audio.preload = "none";
    audio.volume = FOOTER_VOLUME_RATIO * MUSIC_MAX_VOLUME;

    // 绑定事件
    attachAudioListeners(audio);
  }

  // 初始化播放器
  async function initPlayer(playlistConfig: { id: string; server: string }) {
    if (isInitialized) return;
    if (!playlistConfig.id) return;

    // 检查失败次数，如果超过最大次数则不初始化播放器
    const failureCount = getFailureCount();
    if (failureCount >= METING_MAX_FAILURE_COUNT) {
      isDisabled.value = true;
      console.warn(`Meting API 已连续失败 ${failureCount} 次，本次会话不再加载音乐播放器；刷新页面自动重试`);
      return;
    }
    // 以上守卫全过才置位：空 id / 已到失败上限时保持未初始化，后续可用新配置重试，而非被「假置位」卡死
    isInitialized = true;
    isDisposed = false;

    // 注册到播放器管理器
    const manager = getPlayerManager();
    if (manager) {
      manager.registerPlayer("footer", playerId, () => {
        if (audio) {
          audio.pause();
        }
      });
    }

    // 浏览器媒体控制（菜单栏/系统媒体键）接管上下曲
    setupMediaSessionHandlers();

    try {
      const response = await $fetch<Song[]>(`/api/meting?type=playlist&server=${playlistConfig.server}&id=${playlistConfig.id}`);

      // await 期间组件已卸载则放弃后续写入/创建 Audio（异步后残留）
      if (isDisposed) return;

      if (response && Array.isArray(response)) {
        // 请求成功，重置失败计数
        resetFailureCount();
        isDisabled.value = false;

        playlist.value = response;
        // 准备第一首歌
        const firstIndex = pickRandomUnplayedIndex();
        if (firstIndex !== null) {
          playPosition.value = playedIndices.value.length - 1;
          switchToSong(firstIndex);
        }
        isLoaded.value = true;
      }
    } catch (error) {
      console.error("加载音乐列表失败:", error);
      // 增加失败计数
      const newCount = incrementFailureCount();
      console.warn(`Meting API 失败次数: ${newCount}/${METING_MAX_FAILURE_COUNT}`);

      // 如果达到最大失败次数，不显示播放器
      if (newCount >= METING_MAX_FAILURE_COUNT) {
        isDisabled.value = true;
        console.warn(`Meting API 已连续失败 ${METING_MAX_FAILURE_COUNT} 次，音乐播放器已禁用`);
      }
    }
  }

  // 播放/暂停切换
  function togglePlay() {
    if (isPlaying.value) {
      pause();
      return;
    }
    play();
  }

  // 切到歌单里的第 index 首
  // autoplay=false 只备好不播（首曲如此：浏览器会拦自动播放）；
  // 用户主动切歌（媒体控制 / 上一首下一首）传 true 才会立即开播。
  function switchToSong(index: number, autoplay = false) {
    const song = playlist.value[index];
    if (!song) return;

    currentSong.value = song;
    progress.value = 0;
    createAudio(song);
    syncMediaMetadata(song);

    if (!autoplay) return;

    shouldAutoPlay.value = true;
    isPlaying.value = true;
    syncPlaybackState("playing");
    audio?.play().catch(err => {
      console.error("切歌后播放失败:", err);
      isPlaying.value = false;
      shouldAutoPlay.value = false;
      syncPlaybackState("paused");
    });
  }

  // 播放下一首（autoplay 默认 true：用户主动切歌要立即开播；
  // 自然播完/失败续播的内部流程按自身状态显式传值）
  function playNext(autoplay = true) {
    // 回退过就沿播放顺序往前走，不重新随机（避免同一首反复出现）
    if (playPosition.value + 1 < playedIndices.value.length) {
      playPosition.value += 1;
      switchToSong(playedIndices.value[playPosition.value]!, autoplay);
      return;
    }

    const nextIndex = pickRandomUnplayedIndex();
    if (nextIndex === null) return;
    playPosition.value = playedIndices.value.length - 1;
    switchToSong(nextIndex, autoplay);
  }

  // 播放上一首（随机不重复模型下靠播放顺序回退）
  function playPrevious(autoplay = true) {
    if (playPosition.value > 0) {
      playPosition.value -= 1;
      switchToSong(playedIndices.value[playPosition.value]!, autoplay);
      return;
    }

    // 已是第一首 → 从头重播当前这首
    if (audio) {
      audio.currentTime = 0;
      if (!isPlaying.value) togglePlay();
    }
  }

  // 显式播放（媒体控制的 play 动作）：状态与实际不同步时 toggle 会反向操作
  function play() {
    if (!audio || !currentSong.value) return;
    if (isPlaying.value) return;

    // 直接 play()：未就绪时浏览器自行排队、就绪即播，避免旧实现「只设乐观状态
    // 不 play、干等 canplaythrough」造成的 UI 显示播放却迟迟无声。
    shouldAutoPlay.value = true;
    isPlaying.value = true;
    syncPlaybackState("playing");
    audio.play().catch(err => {
      console.error("播放失败:", err);
      isPlaying.value = false;
      shouldAutoPlay.value = false;
      syncPlaybackState("paused");
    });
  }

  // 暂停
  function pause() {
    if (!audio) return;
    audio.pause();
    shouldAutoPlay.value = false;
    isPlaying.value = false;
    syncPlaybackState("paused");
  }

  // 清理资源：注销播放器管理器 + 暂停/解绑 audio + 释放单例。
  // 同时复位 isInitialized：否则 FooterMusic 卸载后重新挂载时 initPlayer 会被 isInitialized 卡死（不再播放）。
  function cleanup() {
    isDisposed = true;
    // 从播放器管理器中注销
    const manager = getPlayerManager();
    if (manager) {
      manager.unregisterPlayer("footer", playerId);
    }

    if (audio) {
      audio.pause();
      detachAudioListeners(audio);
      audio.removeEventListener("canplay", playWhenReady);
      audio = null;
    }
    // 页脚没了，浏览器媒体控制里的歌名也要跟着清掉
    syncMediaMetadata(null);
    syncPlaybackState("none");
    isInitialized = false;
  }

  return {
    playlist,
    currentSong,
    isPlaying,
    isLoaded,
    isDisabled,
    progress,
    playbackFailureCount,
    maxFailureCount: PLAYBACK_MAX_FAILURE_COUNT,
    initPlayer,
    togglePlay,
    play,
    playNext,
    playPrevious,
    cleanup,
    pause,
  };
}
