import { expect, test } from "@playwright/test";

import { ADMIN_SKIP_MSG, cleanupArticle, ensureArticle, getCsrfToken, loginAdmin } from "../_admin";

// 1x1 透明 PNG
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const IMAGE_MD_RE = /!\[[^\]]*\]\((https?:\/\/|\/uploads\/)[^)\s]+\)/;

// Markdown 源码 tab 粘贴图片：上传成功后必须把 ![alt](url) 写进 textarea，
// 且不能被富文本侧过期文档经 writeMarkdownOut 覆盖；保存请求体也要带该 markdown。
test("Markdown 模式粘贴图片插入 markdown 并随保存提交", async ({ page }) => {
  test.setTimeout(120_000);
  test.skip(!(await loginAdmin(page.request)), ADMIN_SKIP_MSG);

  const created = await ensureArticle(page.request);
  test.skip(!created, ADMIN_SKIP_MSG);
  const art = created!;
  const cid = art.cid;

  try {
    await page.goto(`/admin/contents/edit?cid=${cid}`);
    await page.getByRole("tab", { name: "Markdown" }).click();

    const ta = page.locator("textarea.md-source");
    await expect(ta).toBeVisible({ timeout: 30_000 });
    await ta.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("\n\n粘贴前的正文标记");

    await page.evaluate(b64 => {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const file = new File([arr], "paste-shot.png", { type: "image/png" });
      const dt = new DataTransfer();
      dt.items.add(file);
      const el = document.querySelector("textarea.md-source") as HTMLTextAreaElement;
      el.focus();
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
    }, PNG_B64);

    await expect(page.getByText("图片上传成功").first()).toBeVisible({ timeout: 30_000 });

    await expect
      .poll(async () => ta.inputValue(), { timeout: 10_000, message: "粘贴后 textarea 应出现图片 markdown" })
      .toMatch(IMAGE_MD_RE);
    const value = await ta.inputValue();
    expect(value).toContain("粘贴前的正文标记");

    const putPromise = page.waitForRequest(req => req.method() === "PUT" && req.url().includes(`/api/admin/contents/${cid}`));
    await ta.press("Control+s");
    const putReq = await putPromise;
    const body = putReq.postDataJSON() as { content?: string };
    expect(body.content ?? "").toMatch(IMAGE_MD_RE);
  } finally {
    try {
      const listRes = await page.request.get(`/api/attachments/list?cid=${cid}`);
      const list = await listRes.json();
      for (const a of list?.data ?? []) {
        const csrf = await getCsrfToken(page.request);
        await page.request.delete(`/api/attachments/${a.id}`, { headers: { "x-csrf-token": csrf } });
      }
    } catch (err) {
      console.warn("[e2e] 粘贴图片附件清理失败:", err);
    }
    await cleanupArticle(page.request, art);
  }
});
