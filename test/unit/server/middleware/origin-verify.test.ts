import "#test/helpers/nitro-globals";

import { afterAll, describe, expect, test } from "bun:test";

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
const ENV_KEYS = ["ORIGIN_VERIFY_SECRETS", "ORIGIN_VERIFY_HEADER", "ORIGIN_VERIFY_MODE", "ORIGIN_VERIFY_BYPASS_PATHS"] as const;
const ORIGINAL_ENV = Object.fromEntries(ENV_KEYS.map(k => [k, process.env[k]])) as Record<(typeof ENV_KEYS)[number], string | undefined>;

function setEnv(key: (typeof ENV_KEYS)[number], value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, key);
  else process.env[key] = value;
}

function restoreEnv(): void {
  for (const k of ENV_KEYS) setEnv(k, ORIGINAL_ENV[k]);
}

/** 速记：SECRETS/HEADER/MODE/BYPASS → 对应 ORIGIN_VERIFY_* */
function withEnv(vars: Partial<Record<"SECRETS" | "HEADER" | "MODE" | "BYPASS", string | undefined>>, fn: () => void): void {
  const nameOf = {
    SECRETS: "ORIGIN_VERIFY_SECRETS",
    HEADER: "ORIGIN_VERIFY_HEADER",
    MODE: "ORIGIN_VERIFY_MODE",
    BYPASS: "ORIGIN_VERIFY_BYPASS_PATHS",
  } as const;
  for (const [k, v] of Object.entries(vars)) setEnv(nameOf[k as keyof typeof nameOf], v);
  try {
    fn();
  } finally {
    restoreEnv();
  }
}

const ORIGINAL_SSR = process.env.SSR_INTERNAL_REQUEST_SECRET;

afterAll(() => {
  restoreEnv();
  if (ORIGINAL_SSR === undefined) Reflect.deleteProperty(process.env, "SSR_INTERNAL_REQUEST_SECRET");
  else process.env.SSR_INTERNAL_REQUEST_SECRET = ORIGINAL_SSR;
});

describe("origin-verify:未配置密钥", () => {
  test("整体不启用：无密钥头也放行，且不信任 EO-Connecting-IP", () => {
    withEnv({ SECRETS: undefined }, () => {
      const { event, res, context } = makeEvent("/", { "eo-connecting-ip": "1.2.3.4" });
      expect(handler(event)).toBeUndefined();
      expect(res.statusCode).toBe(200);
      expect(context.originVerifiedClientIp).toBeUndefined();
    });
  });
});

describe("origin-verify:密钥正确", () => {
  test("多把密钥任一匹配即放行，并把 EO-Connecting-IP 写入 context", () => {
    withEnv({ SECRETS: "old-secret,new-secret", MODE: "enforce" }, () => {
      for (const secret of ["old-secret", "new-secret"]) {
        const { event, res, context } = makeEvent("/content/1", { "x-eo-origin-auth": secret, "eo-connecting-ip": "1.2.3.4" });
        expect(handler(event)).toBeUndefined();
        expect(res.statusCode).toBe(200);
        expect(context.originVerifiedClientIp).toBe("1.2.3.4");
      }
    });
  });

  test("EO-Connecting-IP 不是合法 IP 时忽略", () => {
    withEnv({ SECRETS: "s1" }, () => {
      const { event, context } = makeEvent("/", { "x-eo-origin-auth": "s1", "eo-connecting-ip": "<script>" });
      handler(event);
      expect(context.originVerifiedClientIp).toBeUndefined();
    });
  });

  test("请求头名大小写不敏感", () => {
    withEnv({ SECRETS: "s1" }, () => {
      const { event, res } = makeEvent("/", { "X-EO-Origin-Auth": "s1" });
      expect(handler(event)).toBeUndefined();
      expect(res.statusCode).toBe(200);
    });
  });

  test("ORIGIN_VERIFY_HEADER 可改头名，默认头名带同一密钥不再放行", () => {
    withEnv({ SECRETS: "s1", HEADER: "x-custom-origin" }, () => {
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
    withEnv({ SECRETS: "s1,s2", MODE: "enforce" }, () => {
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
    withEnv({ SECRETS: "s1" }, () => {
      const { event, res } = makeEvent("/", { "x-eo-origin-auth": "s1-with-much-longer-value" });
      expect(handler(event)).toBe("Forbidden");
      expect(res.statusCode).toBe(403);
    });
  });

  test("log 模式只记日志不拦", () => {
    withEnv({ SECRETS: "s1", MODE: "log" }, () => {
      const { event, res, context } = makeEvent("/", { "eo-connecting-ip": "1.2.3.4" });
      expect(handler(event)).toBeUndefined();
      expect(res.statusCode).toBe(200);
      expect(context.originVerifiedClientIp).toBeUndefined();
    });
  });

  test("SSR 内部请求头正确时放行", () => {
    process.env.SSR_INTERNAL_REQUEST_SECRET = "ssr-secret";
    withEnv({ SECRETS: "s1", MODE: "enforce" }, () => {
      const { event, res } = makeEvent("/api/likes/counts", { "x-ssr-internal-request": "ssr-secret" });
      expect(handler(event)).toBeUndefined();
      expect(res.statusCode).toBe(200);
      const forged = makeEvent("/api/likes/counts", { "x-ssr-internal-request": "nope" });
      expect(handler(forged.event)).toBe("Forbidden");
    });
  });

  test("旁路路径精确匹配（含 query 也放行，子路径不放行）", () => {
    withEnv({ SECRETS: "s1", MODE: "enforce", BYPASS: "/api/health" }, () => {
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
