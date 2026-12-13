import { createHash, timingSafeEqual } from "node:crypto";

import { createError, getHeader, type H3Event } from "h3";

import { OWNER_AGENT_TOKEN_ENV } from "#shared/constants";

function configuredToken(): string {
  return process.env[OWNER_AGENT_TOKEN_ENV]?.trim() ?? "";
}

export function ownerAgentTokenConfigured(): boolean {
  return configuredToken().length > 0;
}

/** 先做定长哈希再比较，避免长度与前缀的时序泄露 */
export function verifyOwnerAgentToken(token: string | null): boolean {
  const expected = configuredToken();
  if (!expected || !token) return false;
  const actualHash = createHash("sha256").update(token).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(actualHash, expectedHash);
}

function readBearerToken(event: H3Event): string | null {
  const header = getHeader(event, "authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  if (!token || token.length > 512) return null;
  return token;
}

/** /api/agent/* 统一鉴权：进程不落库，也不依赖浏览器后台登录态 */
export function requireOwnerAgent(event: H3Event): void {
  if (!ownerAgentTokenConfigured()) {
    throw createError({ statusCode: 401, message: "服务端未配置桌面助手令牌" });
  }
  if (!verifyOwnerAgentToken(readBearerToken(event))) {
    throw createError({ statusCode: 401, message: "桌面助手令牌无效" });
  }
}
