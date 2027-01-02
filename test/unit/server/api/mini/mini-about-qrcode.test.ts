import "#test/helpers/nitro-globals";

import { beforeEach, describe, expect, mock, test } from "bun:test";

import { makeAuthEvent } from "#test/helpers/auth-fakes";
import { mockSharedPrisma } from "#test/helpers/fake-prisma";
import { siteConfig } from "~~/site.config";

mockSharedPrisma();

let qrImpl: (scene: string, page: string) => Promise<Buffer> = async () => {
  throw new Error("未配置微信小程序凭据 WECHAT_MINI_APPID/SECRET");
};
const qrCalls: Array<{ scene: string; page: string }> = [];
mock.module("#server/utils/wechat-mini", () => ({
  generateMiniProgramCode: (scene: string, page: string) => {
    qrCalls.push({ scene, page });
    return qrImpl(scene, page);
  },
  isWechatMiniConfigured: () => true,
}));

const aboutHandler = (await import("#server/api/mini/about.get")).default;
const qrcodeHandler = (await import("#server/api/mini/qrcode.get")).default;

function ev(peer: string, url = "/api/mini/x") {
  return makeAuthEvent({ method: "GET", peer, url, headers: { host: "imqi1.com" } }).event;
}

beforeEach(() => {
  qrCalls.length = 0;
  qrImpl = async () => {
    throw new Error("未配置微信小程序凭据 WECHAT_MINI_APPID/SECRET");
  };
});

describe("mini/about", () => {
  test("返回站点信息:站点名、作者、地址、邮箱、描述", async () => {
    const r = (await aboutHandler(ev("10.9.10.1"))) as unknown as {
      success: boolean;
      data: { siteName: string; author: string; siteUrl: string; email: string; description: string };
    };
    expect(r.success).toBe(true);
    expect(r.data.siteName).toBe(siteConfig.site.name);
    const profileName = siteConfig.pages.links.profile.siteName;
    const expectedAuthor = profileName.includes("/")
      ? profileName.slice(profileName.lastIndexOf("/") + 1).trim()
      : siteConfig.site.ownerName;
    expect(r.data.author).toBe(expectedAuthor);
    expect(r.data.siteUrl).toBe(siteConfig.site.url);
    expect(r.data.email).toBe(siteConfig.pages.aboutLinks.email.replace(/^mailto:/i, ""));
    expect(r.data.description).toBe(siteConfig.seo.description);
  });
});

describe("mini/qrcode", () => {
  test("cid 非法 → 400", async () => {
    for (const cid of ["0", "-1", "abc", "1.5", ""]) {
      await expect(qrcodeHandler(ev("10.9.10.2", `/api/mini/qrcode?cid=${cid}`))).rejects.toMatchObject({
        statusCode: 400,
      });
    }
    expect(qrCalls).toHaveLength(0);
  });

  test("返回小程序码 data URL,scene 为 cid、page 指向详情页", async () => {
    qrImpl = async () => Buffer.from([0xff, 0xd8, 0xff, 0x01]);
    const r = (await qrcodeHandler(ev("10.9.10.3", "/api/mini/qrcode?cid=42"))) as unknown as {
      success: boolean;
      data: { available: boolean; dataUrl: string };
    };
    expect(r.success).toBe(true);
    expect(r.data.available).toBe(true);
    expect(r.data.dataUrl.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(qrCalls).toEqual([{ scene: "42", page: "pages/content/detail" }]);
  });

  test("PNG 小程序码使用 image/png 前缀", async () => {
    qrImpl = async () => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]);
    const r = (await qrcodeHandler(ev("10.9.10.4", "/api/mini/qrcode?cid=7"))) as unknown as {
      data: { dataUrl: string };
    };
    expect(r.data.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });

  test("未配置微信凭据 → available:false", async () => {
    const r = (await qrcodeHandler(ev("10.9.10.5", "/api/mini/qrcode?cid=1"))) as unknown as {
      success: boolean;
      data: { available: boolean; dataUrl: string };
    };
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ available: false, dataUrl: "" });
  });

  test("上游生成失败 → 502", async () => {
    qrImpl = async () => {
      throw new Error("微信小程序码失败: token");
    };
    await expect(qrcodeHandler(ev("10.9.10.6", "/api/mini/qrcode?cid=1"))).rejects.toMatchObject({
      statusCode: 502,
    });
  });
});
