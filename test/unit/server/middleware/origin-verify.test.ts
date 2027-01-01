import "#test/helpers/nitro-globals";

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";

import { siteConfig } from "~~/site.config";

const handler = (await import("#server/middleware/origin-verify")).default as (e: unknown) => unknown;

// 造最小 event：getHeader 读 node.req.headers，setResponseStatus 写 res.statusCode，setResponseHeader 走 res.setHeader
function makeEvent(url: string, headers: Record<string, string> = {}, peer = "127.0.0.1") {
  const resHeaders: Record<string, string> = {};
  const res = {
    statusCode: 200,
    setHeader(name: string, value: string) {
      resHeaders[name] = value;
    },
  };
  const context: Record<string, unknown> = { clientAddress: peer };
  const event = {
    context,
    node: {
      req: { url, method: "GET", headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])) },
      res,
    },
  };
  return { event, res, resHeaders, context };
}

// 环境变量是进程级的：用例前设、后还原，避免污染其它测试
const ENV_KEY = "ORIGIN_VERIFY_SECRETS";
const ORIGINAL_SECRETS = process.env[ENV_KEY];
const MODE_KEY = "ORIGIN_VERIFY_MODE";
const ORIGINAL_MODE = process.env[MODE_KEY];

function setSecrets(value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, ENV_KEY);
  else process.env[ENV_KEY] = value;
}

function withSecrets(value: string | undefined, fn: () => void): void {
  setSecrets(value);
  try {
    fn();
  } finally {
    setSecrets(ORIGINAL_SECRETS);
  }
}

function withMode(value: string | undefined, fn: () => void): void {
  if (value === undefined) Reflect.deleteProperty(process.env, MODE_KEY);
  else process.env[MODE_KEY] = value;
  try {
    fn();
  } finally {
    if (ORIGINAL_MODE === undefined) Reflect.deleteProperty(process.env, MODE_KEY);
    else process.env[MODE_KEY] = ORIGINAL_MODE;
  }
}

const ORIGINAL_SSR = process.env.SSR_INTERNAL_REQUEST_SECRET;
const ORIGIN_VERIFY_CONFIG = siteConfig.edgeone.originVerify;
const ORIGINAL_ORIGIN_VERIFY_CONFIG = {
  ...ORIGIN_VERIFY_CONFIG,
  bypassPaths: [...ORIGIN_VERIFY_CONFIG.bypassPaths],
};

function restoreOriginConfig(): void {
  Object.assign(ORIGIN_VERIFY_CONFIG, ORIGINAL_ORIGIN_VERIFY_CONFIG, {
    bypassPaths: [...ORIGINAL_ORIGIN_VERIFY_CONFIG.bypassPaths],
  });
}

afterEach(() => {
  restoreOriginConfig();
});

beforeEach(() => {
  Reflect.deleteProperty(process.env, MODE_KEY);
});

afterAll(() => {
  restoreOriginConfig();
  setSecrets(ORIGINAL_SECRETS);
  if (ORIGINAL_MODE === undefined) Reflect.deleteProperty(process.env, MODE_KEY);
  else process.env[MODE_KEY] = ORIGINAL_MODE;
  if (ORIGINAL_SSR === undefined) Reflect.deleteProperty(process.env, "SSR_INTERNAL_REQUEST_SECRET");
  else process.env.SSR_INTERNAL_REQUEST_SECRET = ORIGINAL_SSR;
});

describe("origin-verify:未配置密钥", () => {
  test("整体不启用：无密钥头也放行，且不信任 EO-Connecting-IP", () => {
    withSecrets(undefined, () => {
      const { event, res, context } = makeEvent("/", { "eo-connecting-ip": "1.2.3.4" });
      expect(handler(event)).toBeUndefined();
      expect(res.statusCode).toBe(200);
      expect(context.originVerifiedClientIp).toBeUndefined();
    });
  });
});

describe("origin-verify:密钥正确", () => {
  test("多把密钥任一匹配即放行，并把 EO-Connecting-IP 写入 context", () => {
    withSecrets("old-secret,new-secret", () => {
      for (const secret of ["old-secret", "new-secret"]) {
        const { event, res, context } = makeEvent("/content/1", { "x-eo-origin-auth": secret, "eo-connecting-ip": "1.2.3.4" });
        expect(handler(event)).toBeUndefined();
        expect(res.statusCode).toBe(200);
        expect(context.originVerifiedClientIp).toBe("1.2.3.4");
      }
    });
  });

  test("EO-Connecting-IP 不是合法 IP 时忽略", () => {
    withSecrets("s1", () => {
      const { event, context } = makeEvent("/", { "x-eo-origin-auth": "s1", "eo-connecting-ip": "<script>" });
      handler(event);
      expect(context.originVerifiedClientIp).toBeUndefined();
    });
  });

  test("请求头名大小写不敏感", () => {
    withSecrets("s1", () => {
      const { event, res } = makeEvent("/", { "X-EO-Origin-Auth": "s1" });
      expect(handler(event)).toBeUndefined();
      expect(res.statusCode).toBe(200);
    });
  });

  test("site.config 可改头名，默认头名带同一密钥不再放行", () => {
    ORIGIN_VERIFY_CONFIG.header = "x-custom-origin";
    withSecrets("s1", () => {
      const ok = makeEvent("/", { "x-custom-origin": "s1" });
      expect(handler(ok.event)).toBeUndefined();
      const wrongName = makeEvent("/", { "x-eo-origin-auth": "s1" });
      expect(handler(wrongName.event)).toBe("Forbidden");
      expect(wrongName.res.statusCode).toBe(403);
    });
  });
});

describe("origin-verify:密钥缺失或不匹配", () => {
  test("enforce：403 + no-store + 文本正文", () => {
    withSecrets("s1,s2", () => {
      const cases: Record<string, string>[] = [{}, { "x-eo-origin-auth": "wrong" }, { "x-eo-origin-auth": "s1 " }];
      for (const headers of cases) {
        const { event, res, resHeaders } = makeEvent("/api/links", headers);
        expect(handler(event)).toBe("Forbidden");
        expect(res.statusCode).toBe(403);
        expect(resHeaders["Cache-Control"]).toBe("no-store");
        expect(resHeaders["Content-Type"]).toBe("text/plain; charset=utf-8");
      }
    });
  });

  test("长度不同的密钥不抛错且判否", () => {
    withSecrets("s1", () => {
      const { event, res } = makeEvent("/", { "x-eo-origin-auth": "s1-with-much-longer-value" });
      expect(handler(event)).toBe("Forbidden");
      expect(res.statusCode).toBe(403);
    });
  });

  test("site.config 的 mode=log 只记日志不拦", () => {
    ORIGIN_VERIFY_CONFIG.mode = "log";
    withSecrets("s1", () => {
      const { event, res, context } = makeEvent("/", { "eo-connecting-ip": "1.2.3.4" });
      expect(handler(event)).toBeUndefined();
      expect(res.statusCode).toBe(200);
      expect(context.originVerifiedClientIp).toBeUndefined();
    });
  });

  test("SSR 内部请求头正确时放行", () => {
    process.env.SSR_INTERNAL_REQUEST_SECRET = "ssr-secret";
    withSecrets("s1", () => {
      const { event, res } = makeEvent("/api/likes/counts", { "x-ssr-internal-request": "ssr-secret" });
      expect(handler(event)).toBeUndefined();
      expect(res.statusCode).toBe(200);
      const forged = makeEvent("/api/likes/counts", { "x-ssr-internal-request": "nope" });
      expect(handler(forged.event)).toBe("Forbidden");
    });
  });

  test("旁路路径精确匹配（含 query 也放行，子路径不放行）", () => {
    ORIGIN_VERIFY_CONFIG.bypassPaths = ["/api/health"];
    withSecrets("s1", () => {
      for (const url of ["/api/health", "/api/health?probe=1"]) {
        const { event, res } = makeEvent(url);
        expect(handler(event)).toBeUndefined();
        expect(res.statusCode).toBe(200);
      }
      const sub = makeEvent("/api/health/sub");
      expect(handler(sub.event)).toBe("Forbidden");
    });
  });
});

describe("origin-verify:site.config 配置", () => {
  test("总开关关闭时即使配了密钥和错误头也放行", () => {
    ORIGIN_VERIFY_CONFIG.enabled = false;
    withSecrets("s1", () => {
      const { event, res } = makeEvent("/", { "x-eo-origin-auth": "wrong" });
      expect(handler(event)).toBeUndefined();
      expect(res.statusCode).toBe(200);
    });
  });

  test("使用 originVerify.header / bypassPaths / mode", () => {
    ORIGIN_VERIFY_CONFIG.header = "x-site-origin";
    ORIGIN_VERIFY_CONFIG.mode = "enforce";
    ORIGIN_VERIFY_CONFIG.bypassPaths = ["/api/health"];
    withSecrets("s1", () => {
      const ok = makeEvent("/", { "x-site-origin": "s1" });
      expect(handler(ok.event)).toBeUndefined();
      const bypass = makeEvent("/api/health");
      expect(handler(bypass.event)).toBeUndefined();
      const wrong = makeEvent("/", { "x-eo-origin-auth": "s1" });
      expect(handler(wrong.event)).toBe("Forbidden");
    });
  });

  test("ORIGIN_VERIFY_MODE 覆盖 site.config 的 mode", () => {
    ORIGIN_VERIFY_CONFIG.mode = "enforce";
    withSecrets("s1", () => {
      withMode("log", () => {
        const { event, res } = makeEvent("/");
        expect(handler(event)).toBeUndefined();
        expect(res.statusCode).toBe(200);
      });
    });
    ORIGIN_VERIFY_CONFIG.mode = "log";
    withSecrets("s1", () => {
      withMode("ENFORCE", () => {
        const { event, res } = makeEvent("/");
        expect(handler(event)).toBe("Forbidden");
        expect(res.statusCode).toBe(403);
      });
    });
  });

  test("ORIGIN_VERIFY_MODE 非法或为空时回退 site.config 的 mode", () => {
    ORIGIN_VERIFY_CONFIG.mode = "log";
    withSecrets("s1", () => {
      withMode("invalid", () => {
        const invalid = makeEvent("/");
        expect(handler(invalid.event)).toBeUndefined();
        expect(invalid.res.statusCode).toBe(200);
      });
      withMode(undefined, () => {
        const empty = makeEvent("/");
        expect(handler(empty.event)).toBeUndefined();
        expect(empty.res.statusCode).toBe(200);
      });
    });
  });
});
