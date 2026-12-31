/**
 * useAudioPlayer 关键不变式:
 *  1) initPlayer 成功 → playlist/currentSong/isLoaded 有值;isInitialized=true 阻止二次
 *  2) 空 playlistConfig.id → 不初始化(留作刷新重试)
 *  3) $fetch /api/meting 失败累加 metingFailureCount;达 3 次后 isDisabled=true 永不再加载
 *  4) cleanup 复位 isInitialized=false
 *  5) dispose during await($fetch 返回前 cleanup)→ 不创建 audio、不写 state
 *  6) togglePlay 时 audio=null → 不动 isPlaying
 *  7) playNext:未播放过的优先;全部播过 → 重置 playedIndices 再选
 *
 * 注:模块级 metingFailureCount 跨 test 累积,bun:test 串行跑。
 * 测试顺序: 成功 → togglePlay/playNext(mfc=0) → 失败累积 → isDisabled → cleanup/dispose。
 * mfc 达 3 后永远不重置(产品行为),后续 init 全部走"立即 return"分支。
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

import { MUSIC_MAX_VOLUME } from "#shared/constants";

let win: Window;
let origFetch: typeof globalThis.$fetch;
// Media Session 桩：happy-dom 不实现，记录 handler 以便断言
let mediaHandlers: Record<string, () => void>;
let mediaMetadata: { title?: string } | null;

interface Song {
  name: string;
  url: string;
  artist: string;
  pic: string;
  lrc: string;
}
const fakeSongs: Song[] = [
  { name: "A", url: "https://x/a.mp3", artist: "x", pic: "https://x/a.jpg", lrc: "" },
  { name: "B", url: "https://x/b.mp3", artist: "x", pic: "https://x/b.jpg", lrc: "" },
  { name: "C", url: "https://x/c.mp3", artist: "x", pic: "https://x/c.jpg", lrc: "" },
];

beforeEach(() => {
  win = new Window();
  // happy-dom 不暴露 Audio 全局 → useAudioPlayer 内的 new Audio() 抛 ReferenceError
  // 把 win.Audio / win.HTMLAudioElement 注入 globalThis
  Object.assign(globalThis, {
    window: win,
    document: win.document,
    HTMLElement: win.HTMLElement,
    Audio: win.Audio,
    HTMLAudioElement: win.HTMLAudioElement,
  });
  origFetch = globalThis.$fetch;
  mediaHandlers = {};
  mediaMetadata = null;
  // 注入 Media Session 桩（happy-dom 无实现）
  Object.assign(globalThis, {
    navigator: {
      mediaSession: {
        metadata: null,
        playbackState: "none",
        setActionHandler: (action: string, handler: (() => void) | null) => {
          if (handler) mediaHandlers[action] = handler;
          else Reflect.deleteProperty(mediaHandlers, action);
        },
      },
    },
    MediaMetadata: class {
      title: string;
      artist: string;
      constructor(init: { title?: string; artist?: string }) {
        this.title = init.title ?? "";
        this.artist = init.artist ?? "";
        mediaMetadata = { title: this.title };
      }
    },
  });
});

afterEach(async () => {
  // 复位 audio 单例 + isInitialized(供下一个 test 干净跑)
  const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
  useAudioPlayer().cleanup();
  // 重置 useState 共享状态(跨 useAudioPlayer() 调用共享)
  useState<Song[]>("audio:playlist", () => []).value = [];
  useState<Song | null>("audio:currentSong", () => null).value = null;
  useState<boolean>("audio:isPlaying", () => false).value = false;
  useState<boolean>("audio:isLoaded", () => false).value = false;
  useState<boolean>("audio:isDisabled", () => false).value = false;
  useState<number>("audio:progress", () => 0).value = 0;
  useState<boolean>("audio:shouldAutoPlay", () => false).value = false;
  useState<number[]>("audio:playedIndices", () => []).value = [];
  useState<number>("audio:playPosition", () => -1).value = -1;
  useState<number>("audio:playbackFailureCount", () => 0).value = 0;
  globalThis.$fetch = origFetch;
});

function setFetchOk(): void {
  globalThis.$fetch = (async () => fakeSongs) as unknown as typeof globalThis.$fetch;
}
function setFetchFail(): void {
  globalThis.$fetch = (async () => {
    throw new Error("meting 502");
  }) as unknown as typeof globalThis.$fetch;
}

describe("useAudioPlayer initPlayer 成功路径", () => {
  test("成功 → playlist/currentSong/isLoaded 有值;isInitialized=true 阻止二次", async () => {
    let calls = 0;
    globalThis.$fetch = (async () => {
      calls++;
      return fakeSongs;
    }) as unknown as typeof globalThis.$fetch;

    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "playlist-1", server: "netease" });
    expect(calls).toBe(1);
    expect(player.playlist.value).toEqual(fakeSongs);
    expect(player.currentSong.value).not.toBeNull();
    expect(player.isLoaded.value).toBe(true);
    expect(player.isDisabled.value).toBe(false);

    // 第二次 initPlayer → 立即 return,不调 fetch
    await player.initPlayer({ id: "playlist-2", server: "netease" });
    expect(calls).toBe(1);
  });

  test("playlistConfig.id 为空 → 不初始化、不调 fetch", async () => {
    let calls = 0;
    globalThis.$fetch = (async () => {
      calls++;
      return fakeSongs;
    }) as unknown as typeof globalThis.$fetch;

    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "", server: "netease" });
    expect(calls).toBe(0);
    expect(player.playlist.value).toEqual([]);
    expect(player.isLoaded.value).toBe(false);
  });
});

describe("useAudioPlayer togglePlay / dispose (mfc=0 时跑)", () => {
  test("togglePlay 时 audio 未创建 → 直接 return,不动 isPlaying", async () => {
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    expect(player.isPlaying.value).toBe(false);
    player.togglePlay();
    expect(player.isPlaying.value).toBe(false);
  });

  test("dispose during await($fetch 返回前 cleanup)→ 不写 state", async () => {
    let release!: (songs: Song[]) => void;
    globalThis.$fetch = (async () =>
      new Promise<Song[]>(r => {
        release = r;
      })) as unknown as typeof globalThis.$fetch;
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    const p = player.initPlayer({ id: "p", server: "netease" });
    player.cleanup(); // fetch 返回前 → 触发 isDisposed=true
    expect(typeof release).toBe("function");
    release(fakeSongs);
    await p;
    expect(player.playlist.value).toEqual([]);
    expect(player.isLoaded.value).toBe(false);
  });

  test("playNext:从未播放过的优先;全部播过 → 重置 playedIndices 再选", async () => {
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });
    const firstSong = player.currentSong.value;
    expect(firstSong).not.toBeNull();

    // 调 playNext 多次直到全部 3 首都播过
    const seen: Song[] = [firstSong!];
    let safety = 20;
    while (safety-- > 0) {
      player.playNext();
      const cur = player.currentSong.value;
      if (!cur) break;
      seen.push(cur);
      const distinct = new Set(seen.map(s => s.url));
      if (distinct.size === 3) break;
    }
    expect(new Set(seen.map(s => s.url)).size).toBe(3);
  });
});

describe("useAudioPlayer 上一首/下一首与 Media Session (mfc=0 时跑)", () => {
  test("playPrevious 回到上一首；再 playNext 沿顺序回到那首（不重新随机）", async () => {
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });

    const first = player.currentSong.value!.url;
    player.playNext();
    const second = player.currentSong.value!.url;
    expect(second).not.toBe(first);

    player.playPrevious();
    expect(player.currentSong.value!.url).toBe(first);

    // 下一首应沿播放顺序回到刚才那首，而不是再随机一次
    player.playNext();
    expect(player.currentSong.value!.url).toBe(second);
  });

  test("playPrevious 在第一首时重播当前（进度归零）", async () => {
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });

    const first = player.currentSong.value!.url;
    player.playPrevious();
    expect(player.currentSong.value!.url).toBe(first);
  });

  test("Media Session：注册上下曲 handler 并同步歌名", async () => {
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });

    expect(typeof mediaHandlers.play).toBe("function");
    expect(typeof mediaHandlers.pause).toBe("function");
    expect(typeof mediaHandlers.nexttrack).toBe("function");
    expect(typeof mediaHandlers.previoustrack).toBe("function");
    expect(mediaMetadata?.title).toBe(player.currentSong.value!.name);

    // 下一首 handler 要真的切歌
    const before = player.currentSong.value!.url;
    mediaHandlers.nexttrack!();
    expect(player.currentSong.value!.url).not.toBe(before);
  });

  test("cleanup 后清掉 Media Session 的歌名", async () => {
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });
    player.cleanup();
    expect((globalThis.navigator as unknown as { mediaSession: { metadata: unknown } }).mediaSession.metadata).toBeNull();
  });
});

describe("useAudioPlayer 切歌状态不变式", () => {
  // 假 Audio：pause() 异步派发 pause 事件（浏览器的真实行为）。
  // 页脚音乐渲染两份（移动端抽屉 + PC 端），两处 useAudioPlayer() 闭包不同；
  // 若监听器按各自闭包挂载，旧元素的 pause 事件摘不掉，会把 isPlaying 打回 false、
  // shouldAutoPlay 清零 —— 表现为「媒体控制切歌后新曲不播、胶囊点不动」。
  class FakeAudio extends EventTarget {
    src: string;
    preload = "";
    currentTime = 0;
    duration = 0;
    paused = true;
    constructor(src?: string) {
      super();
      this.src = src ?? "";
    }
    play() {
      this.paused = false;
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    }
    pause() {
      if (this.paused) return;
      this.paused = true;
      setTimeout(() => this.dispatchEvent(new Event("pause")), 0);
    }
    load() {}
  }

  test("切歌后仍是播放态，且新曲立即开播", async () => {
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });

    player.togglePlay();
    expect(player.isPlaying.value).toBe(true);
    const first = player.currentSong.value!.url;

    player.playNext();
    expect(player.isPlaying.value).toBe(true);
    expect(player.currentSong.value!.url).not.toBe(first);

    // 旧元素的 pause 事件（异步派发）不得把状态打回 false
    await new Promise(r => setTimeout(r, 10));
    expect(player.isPlaying.value).toBe(true);
  });

  test("首曲与切歌后的每一首 <audio> 都带固定音量", async () => {
    const created: RecordingAudio[] = [];
    class RecordingAudio extends FakeAudio {
      volume = 1;
      constructor(src?: string) {
        super(src);
        created.push(this);
      }
    }
    (globalThis as unknown as { Audio: unknown }).Audio = RecordingAudio;
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });

    player.playNext();
    expect(created.length).toBe(2);
    // 胶囊无音量控件：固定按音量上限的一半播放
    for (const el of created) expect(el.volume).toBeCloseTo(MUSIC_MAX_VOLUME * 0.5, 5);
  });

  test("每首 <audio> 都不预载：访客未点播放前不拉整首 MP3", async () => {
    const created: FakeAudio[] = [];
    class RecordingAudio extends FakeAudio {
      constructor(src?: string) {
        super(src);
        created.push(this);
      }
    }
    (globalThis as unknown as { Audio: unknown }).Audio = RecordingAudio;
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });

    player.playNext();
    expect(created.length).toBe(2);
    for (const el of created) expect(el.preload).toBe("none");
  });
  test("两个实例共用同一份 <audio>：旧元素 pause 事件不会打到另一份闭包", async () => {
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const a = useAudioPlayer();
    const b = useAudioPlayer();
    await a.initPlayer({ id: "p", server: "netease" });

    a.togglePlay();
    expect(a.isPlaying.value).toBe(true);

    b.playNext();
    await new Promise(r => setTimeout(r, 10));
    expect(a.isPlaying.value).toBe(true);
  });
});

describe("useAudioPlayer 后台挂起不算故障", () => {
  // 浏览器在不可见页面（Alt+Tab / 被遮挡 / 最小化）会挂起媒体加载，<audio> 必抛 stalled。
  // 那是浏览器行为不是网络故障：照常处理会连锁切歌（每次切歌 pause 掉正在放的那首），
  // 攒够 5 次整个页脚音乐被停用 ⇒ 隐藏期间必须忽略 stalled。
  class FakeAudio extends EventTarget {
    static instances: FakeAudio[] = [];
    src: string;
    preload = "";
    currentTime = 0;
    duration = 0;
    paused = true;
    constructor(src?: string) {
      super();
      this.src = src ?? "";
      FakeAudio.instances.push(this);
    }
    play() {
      this.paused = false;
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    }
    pause() {
      if (this.paused) return;
      this.paused = true;
      setTimeout(() => this.dispatchEvent(new Event("pause")), 0);
    }
    load() {}
  }

  function setVisibility(state: "hidden" | "visible"): void {
    Object.defineProperty(win.document, "visibilityState", { configurable: true, get: () => state });
  }

  function setFocus(focused: boolean): void {
    // hasFocus 是方法，属性得放函数而非布尔值
    Object.defineProperty(win.document, "hasFocus", { configurable: true, value: () => focused });
  }

  test("页面隐藏时 stalled → 不切歌、不计数、不断播、不停用", async () => {
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
    FakeAudio.instances = [];
    setVisibility("hidden");
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });
    player.togglePlay();
    expect(player.isPlaying.value).toBe(true);
    const songBefore = player.currentSong.value!.url;

    FakeAudio.instances.at(-1)!.dispatchEvent(new Event("stalled"));

    expect(player.currentSong.value!.url).toBe(songBefore);
    expect(player.playbackFailureCount.value).toBe(0);
    expect(player.isDisabled.value).toBe(false);
    expect(player.isPlaying.value).toBe(true);
  });

  test("页面可见时 stalled → 仍按故障处理（切歌 + 计数）", async () => {
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
    FakeAudio.instances = [];
    setVisibility("visible");
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });
    player.togglePlay();
    const songBefore = player.currentSong.value!.url;

    FakeAudio.instances.at(-1)!.dispatchEvent(new Event("stalled"));

    // 可见时按故障处理：切下一首（计数会被新曲成功开播清零，故只断言切歌与未停用）
    expect(player.currentSong.value!.url).not.toBe(songBefore);
    expect(player.isDisabled.value).toBe(false);
  });

  test("页面隐藏时系统媒体控制的 pause 动作 → 不暂停（Chrome 焦点切换会派发该动作）", async () => {
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
    FakeAudio.instances = [];
    setVisibility("hidden");
    setFocus(false);
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });
    player.togglePlay();
    expect(player.isPlaying.value).toBe(true);

    mediaHandlers.pause!();

    expect(player.isPlaying.value).toBe(true);
    expect(FakeAudio.instances.at(-1)!.paused).toBe(false);
  });

  test("页面可见且有焦点时系统媒体控制的 pause 动作 → 照常暂停", async () => {
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
    FakeAudio.instances = [];
    setVisibility("visible");
    setFocus(true);
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });
    player.togglePlay();
    expect(player.isPlaying.value).toBe(true);

    mediaHandlers.pause!();

    expect(player.isPlaying.value).toBe(false);
    expect(FakeAudio.instances.at(-1)!.paused).toBe(true);
  });
});

describe("useAudioPlayer initPlayer 失败闸门(累积)", () => {
  test("mfc=0:首次失败 → 失败计数累加;isDisabled 未触发", async () => {
    setFetchFail();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });
    // 之前 mfc=0(playNext 测试成功 reset 过一次)+本次 1 次 = 1;未达上限
    expect(player.isDisabled.value).toBe(false);
    expect(player.playlist.value).toEqual([]);
  });

  test("mfc=1:再失败 1 次 → 累计到 2,isDisabled 仍未触发", async () => {
    setFetchFail();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });
    expect(player.isDisabled.value).toBe(false);
  });

  test("mfc=2:再失败 1 次 → 累计到 3,isDisabled=true", async () => {
    setFetchFail();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });
    expect(player.isDisabled.value).toBe(true);
  });

  test("mfc=3 已禁用:后续 initPlayer 立即 return,不调 fetch", async () => {
    let calls = 0;
    globalThis.$fetch = (async () => {
      calls++;
      return fakeSongs;
    }) as unknown as typeof globalThis.$fetch;
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    await player.initPlayer({ id: "p", server: "netease" });
    expect(calls).toBe(0);
    expect(player.isDisabled.value).toBe(true);
    expect(player.playlist.value).toEqual([]);
  });
});

describe("useAudioPlayer cleanup (mfc 已 3 后)", () => {
  test("cleanup → isInitialized=false(mfc 已 3 不变),不调 fetch 时不影响 isDisabled", async () => {
    setFetchOk();
    const { useAudioPlayer } = await import("~/composables/useAudioPlayer");
    const player = useAudioPlayer();
    player.cleanup();
    // cleanup 后 isInitialized=false,但 mfc=3 → init 仍立即 return
    let calls = 0;
    globalThis.$fetch = (async () => {
      calls++;
      return fakeSongs;
    }) as unknown as typeof globalThis.$fetch;
    await player.initPlayer({ id: "p", server: "netease" });
    expect(calls).toBe(0);
    expect(player.isDisabled.value).toBe(true);
  });
});
