import { setCookie } from "h3";

import { setSession } from "#server/lib/auth";
import { getClientIp } from "#server/utils/client-ip";
import { prisma } from "#server/utils/prisma";
import { validateCsrfToken } from "#server/utils/csrf";
import { verifyTOTPStep, totpStepValidUntil } from "#server/utils/totp";
import { resolveTrustedDeviceName } from "#server/utils/trusted-device-name";
import { log } from "#server/utils/log";
import { checkLoginRateLimit, recordLoginFailure, resetLoginAttempts } from "#server/utils/login-rate-limit";
import { decodeLoginChallenge, TRUSTED_DEVICE_COOKIE } from "#server/utils/security-token";
import { consumeChallenge, consumeTotpStep, isChallengeConsumed, isTotpStepUsed } from "#server/utils/login-replay-guard";
import { createTrustedDevice, generateDeviceId, TRUST_DAYS } from "#server/utils/trusted-device";

/**
 * 登录第二因素（TOTP）校验：密码已通过、登录返回 pending2FA + challenge 后调用。
 * 校验 CSRF → challenge（绑定 uid、5 分钟、只能用一次）→ 6 位动态码（同一时间步只接受一次）→ 建会话（可选「信任此设备」）。
 */
export default defineEventHandler(async event => {
  const body = await readBody(event);
  const { csrfToken, challenge, code, rememberDevice, name: rawDeviceName } = body ?? {};

  if (typeof challenge !== "string" || typeof code !== "string" || !/^\d{6}$/.test(code.trim())) {
    throw createError({ statusCode: 400, message: "请输入 6 位动态验证码" });
  }

  const ip = getClientIp(event);
  const limit = await checkLoginRateLimit(ip);
  if (limit.locked) {
    const retryAfterSec = Math.ceil(limit.retryAfter / 1000);
    setResponseHeader(event, "Retry-After", retryAfterSec);
    throw createError({
      statusCode: 429,
      message: `尝试过于频繁，请 ${retryAfterSec} 秒后重试`,
    });
  }

  if (!validateCsrfToken(event, csrfToken)) {
    throw createError({ statusCode: 403, message: "CSRF token 验证失败，请刷新页面重试" });
  }

  // challenge 与某用户的本次登录强绑定
  const decoded = decodeLoginChallenge(challenge);
  if (!decoded || (await isChallengeConsumed(challenge))) {
    throw createError({ statusCode: 400, message: "登录已过期，请重新登录" });
  }
  const { uid, exp } = decoded;

  const user = await prisma.users.findUnique({
    where: { uid },
    select: {
      uid: true,
      name: true,
      nickname: true,
      mail: true,
      avatar: true,
      totp_secret: true,
      totp_enabled: true,
    },
  });

  if (!user || !user.totp_enabled || !user.totp_secret) {
    throw createError({ statusCode: 400, message: "该账户未启用两步验证" });
  }

  const step = verifyTOTPStep(user.totp_secret, code);
  if (step === null) {
    await recordLoginFailure(ip);
    log.auth("2FA失败", { 用户: user.name, IP: ip });
    throw createError({ statusCode: 401, message: "动态验证码错误" });
  }
  if (await isTotpStepUsed(uid, step)) {
    await recordLoginFailure(ip);
    log.auth("2FA失败", { 用户: user.name, IP: ip, 原因: "动态码重放" });
    throw createError({ statusCode: 401, message: "该动态验证码已使用，请等待下一组验证码" });
  }

  // TOTP 通过：标记本次 challenge 与该时间步已消费，清失败计数，可选写「信任此设备」cookie
  await consumeChallenge(challenge, uid, exp);
  await consumeTotpStep(uid, step, totpStepValidUntil(step));
  await resetLoginAttempts(ip);
  if (rememberDevice) {
    // 把「信任此设备」记录到库，cookie 只存 deviceId（DB 为准，可后台撤回/过期）
    const deviceId = generateDeviceId();
    // 未填写自定义名称时，使用请求 UA 识别出的浏览器名称。
    const deviceName = resolveTrustedDeviceName(rawDeviceName, getHeader(event, "user-agent") || "");
    await createTrustedDevice({
      userId: user.uid,
      deviceId,
      name: deviceName,
      ip,
    });
    setCookie(event, TRUSTED_DEVICE_COOKIE, deviceId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      maxAge: TRUST_DAYS * 24 * 3600,
      path: "/",
    });
  }

  await setSession(event, {
    uid: user.uid,
    name: user.name,
    nickname: user.nickname,
    mail: user.mail,
    avatar: user.avatar,
  });
  log.auth("2FA通过", { 用户: user.name, IP: ip, 信任设备: !!rememberDevice });

  return {
    success: true,
    user: {
      uid: user.uid,
      name: user.name,
      nickname: user.nickname,
      mail: user.mail,
      avatar: user.avatar,
    },
  };
});
