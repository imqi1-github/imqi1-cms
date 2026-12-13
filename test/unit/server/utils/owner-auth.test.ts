import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { OWNER_AGENT_TOKEN_ENV } from "#shared/constants";
import { ownerAgentTokenConfigured, verifyOwnerAgentToken } from "#server/utils/owner-auth";

const original = process.env[OWNER_AGENT_TOKEN_ENV];

beforeEach(() => {
  process.env[OWNER_AGENT_TOKEN_ENV] = "imq_test_token";
});

afterEach(() => {
  if (original === undefined) Reflect.deleteProperty(process.env, OWNER_AGENT_TOKEN_ENV);
  else process.env[OWNER_AGENT_TOKEN_ENV] = original;
});

describe("ownerAgentTokenConfigured", () => {
  test("配置非空令牌时为 true", () => {
    expect(ownerAgentTokenConfigured()).toBe(true);
  });

  test("令牌为空或只有空白时为 false", () => {
    process.env[OWNER_AGENT_TOKEN_ENV] = "   ";
    expect(ownerAgentTokenConfigured()).toBe(false);
  });
});

describe("verifyOwnerAgentToken", () => {
  test("完全匹配才通过", () => {
    expect(verifyOwnerAgentToken("imq_test_token")).toBe(true);
    expect(verifyOwnerAgentToken("imq_test_tokenx")).toBe(false);
    expect(verifyOwnerAgentToken("IMQ_TEST_TOKEN")).toBe(false);
  });

  test("空 token / null / 环境变量未配置都不通过", () => {
    expect(verifyOwnerAgentToken("")).toBe(false);
    expect(verifyOwnerAgentToken(null)).toBe(false);
    Reflect.deleteProperty(process.env, OWNER_AGENT_TOKEN_ENV);
    expect(verifyOwnerAgentToken("imq_test_token")).toBe(false);
  });

  test("环境变量首尾空白会被忽略", () => {
    process.env[OWNER_AGENT_TOKEN_ENV] = "  imq_padded  ";
    expect(verifyOwnerAgentToken("imq_padded")).toBe(true);
  });
});
