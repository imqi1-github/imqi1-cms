import type { MiniQrcodeData, MiniQrcodeResponse } from "#server/types/apis/mini";
import { generateMiniProgramCode } from "#server/utils/wechat-mini";

/**
 * 文章小程序码（GET ?cid=<内容id>）：返回 base64 data URL，供小程序端分享海报绘制。
 * 未配置微信小程序凭据时返回 available:false，端上仍可生成不带码的海报。
 */
export default defineEventHandler(async event => {
  const cid = Number(getQuery(event).cid);
  if (!Number.isInteger(cid) || cid <= 0) {
    throw createError({ statusCode: 400, message: "无效 cid" });
  }

  try {
    const bytes = await generateMiniProgramCode(String(cid), "pages/content/detail");
    const isPng = bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const data: MiniQrcodeData = {
      available: true,
      dataUrl: `data:${isPng ? "image/png" : "image/jpeg"};base64,${bytes.toString("base64")}`,
    };
    return { success: true, data } satisfies MiniQrcodeResponse;
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg.includes("未配置")) {
      return { success: true, data: { available: false, dataUrl: "" } } satisfies MiniQrcodeResponse;
    }
    console.error("[mini/qrcode]", msg);
    throw createError({ statusCode: 502, message: "小程序码生成失败" });
  }
});
