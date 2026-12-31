import { createHash } from "crypto";

import { getSessionStore } from "#server/utils/session-store";

/**
 * 登录第二因素的一次性消费标记（防重放）：
 *  - challenge 是无状态 HMAC 令牌，自身做不到「用过即废」，这里记录已消费；
 *  - 同一用户的同一 TOTP 时间步只接受一次（RFC 6238 §5.2）。
 * 标记落在会话存储里，memory / file / database 随 sessionStoreType 配置走，过期由各 store 的 get/cleanup 自清。
 * 键名只含 [a-z0-9-]：file 存储直接把它拼成文件名，冒号在 NTFS 上会被当作数据流分隔符。
 */
const KEY_PREFIX = "login-replay";
const MARKER_AUTHCODE = "consumed";

function markerKey(kind: "challenge" | "totp", subject: string): string {
  return `${KEY_PREFIX}-${kind}-${createHash("sha256").update(subject).digest("hex")}`;
}

async function hasMarker(key: string): Promise<boolean> {
  const store = await getSessionStore();
  return (await store.get(key)) !== null;
}

async function writeMarker(key: string, userId: number, expires: number): Promise<void> {
  const store = await getSessionStore();
  await store.set(key, { userId, authCode: MARKER_AUTHCODE, expires });
}

export async function isChallengeConsumed(challenge: string): Promise<boolean> {
  return hasMarker(markerKey("challenge", challenge));
}

export async function consumeChallenge(challenge: string, userId: number, expires: number): Promise<void> {
  await writeMarker(markerKey("challenge", challenge), userId, expires);
}

export async function isTotpStepUsed(userId: number, step: number): Promise<boolean> {
  return hasMarker(markerKey("totp", `${userId}:${step}`));
}

export async function consumeTotpStep(userId: number, step: number, expires: number): Promise<void> {
  await writeMarker(markerKey("totp", `${userId}:${step}`), userId, expires);
}
