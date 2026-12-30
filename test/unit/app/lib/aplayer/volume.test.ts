/**
 * aplayer 音量折算：音量条比例（0~1）× MUSIC_MAX_VOLUME = <audio> 实际音量。
 * 覆盖：默认音量、满格封顶、中间比例、volume() 返回值、localStorage 存的是比例、
 * 静音/取消静音还原（取消静音不能再折算一次）。
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";

import "#test/unit/app/lib/aplayer/setup-globals";

import { MUSIC_MAX_VOLUME } from "#shared/constants";
import { libEl } from "#test/helpers/happy-dom-cast";
import type APlayerType from "~/lib/aplayer/player";

let APlayer: typeof APlayerType;
let player: APlayerType | null = null;

beforeAll(async () => {
  // 必须动态导入：aplayer 依赖的 smoothscroll 在模块顶层探 window/history，
  // 静态 import 会在 setup-globals 之前求值 → 拿到 undefined 的 smoothScroll
  APlayer = (await import("~/lib/aplayer/player")).default;
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  // destroy 会清掉 Timer 的 interval（否则测试进程被 setInterval 吊住）
  player?.destroy();
  player = null;
});

function makePlayer(volume?: number): APlayerType {
  const container = libEl(document.createElement("div"));
  document.body.appendChild(container);
  player = new APlayer({
    container,
    audio: [{ name: "n", artist: "a", url: "https://x/a.mp3", cover: "https://x/a.jpg" }],
    ...(volume === undefined ? {} : { volume }),
  });
  return player;
}

describe("APlayer 音量折算", () => {
  test("默认音量比例 0.7 → 实际音量 = 0.7 × MUSIC_MAX_VOLUME", () => {
    const p = makePlayer();
    expect(p.audio.volume).toBeCloseTo(0.7 * MUSIC_MAX_VOLUME, 5);
  });

  test("volume(1) → 实际音量封顶在 MUSIC_MAX_VOLUME,音量条满格", () => {
    const p = makePlayer();
    p.volume(1);
    expect(p.audio.volume).toBeCloseTo(MUSIC_MAX_VOLUME, 5);
    expect(p.template.volume.style.height).toBe("100%");
  });

  test("volume(0.5) → 实际音量 = 0.5 × MUSIC_MAX_VOLUME,音量条半格", () => {
    const p = makePlayer();
    p.volume(0.5);
    expect(p.audio.volume).toBeCloseTo(0.5 * MUSIC_MAX_VOLUME, 5);
    expect(p.template.volume.style.height).toBe("50%");
  });

  test("volume() 返回音量条比例（0~1），不是绝对音量", () => {
    const p = makePlayer();
    p.volume(0.4);
    expect(p.volume()).toBeCloseTo(0.4, 5);
    expect(p.volumeRatio).toBeCloseTo(0.4, 5);
  });

  test("localStorage 存的是音量条比例（旧数据 0.8 → 实际 0.8 × 上限）", () => {
    const p = makePlayer();
    p.volume(0.8);
    const stored = JSON.parse(localStorage.getItem("aplayer-setting")!);
    expect(stored.volume).toBeCloseTo(0.8, 5);
    expect(p.audio.volume).toBeCloseTo(0.8 * MUSIC_MAX_VOLUME, 5);
  });

  test("静音 → volume() 返回 0；取消静音 → 还原静音前比例（不二次折算）", () => {
    const p = makePlayer();
    p.volume(0.6);
    const before = p.audio.volume;

    p.template.volumeButton.dispatchEvent(new window.Event("click"));
    expect(p.audio.muted).toBe(true);
    expect(p.volume()).toBe(0);

    p.template.volumeButton.dispatchEvent(new window.Event("click"));
    expect(p.audio.muted).toBe(false);
    expect(p.audio.volume).toBeCloseTo(before, 5);
  });

  test("音量图标：满格 volumeUp / 中间 volumeDown / 静音 volumeOff", () => {
    const p = makePlayer();
    const isUp = () => p.template.volumeButton.innerHTML.includes("M29.728");
    const isDown = () => p.template.volumeButton.innerHTML.includes("M20.576") && !isUp();

    p.volume(1);
    expect(isUp()).toBe(true);

    p.volume(0.5);
    expect(isDown()).toBe(true);

    p.template.volumeButton.dispatchEvent(new window.Event("click"));
    expect(isUp()).toBe(false);
    expect(isDown()).toBe(false);
  });
});
