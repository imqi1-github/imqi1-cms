import { expect, test, type Locator, type Page } from "@playwright/test";

import { ADMIN_SKIP_MSG, loginAdmin } from "../_admin";

// 编辑器查找替换：后台文章编辑页(不保存,不落库,无需清理)
// 富文本走 ProseMirror 查找/Decoration 高亮,源码模式走 textarea + 镜像层高亮;两种模式都要覆盖
const RICH_TEXT = "Hello world. Hello again. hello WORLD. target.";

function findPanel(page: Page) {
  const panel = page.locator(".find-panel");
  const query = panel.locator("input[data-find-query]");
  const replace = panel.locator("input[data-find-replace]");
  const counter = panel.locator("span[aria-live]");
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const richMarks = page.locator(".ProseMirror .find-match, .ProseMirror .find-match-current");
  const mdMarks = page.locator(".md-mirror mark");
  const editor = page.locator(".ProseMirror").first();
  const mdSource = page.locator("textarea.md-source");
  return { panel, query, replace, counter, button, richMarks, mdMarks, editor, mdSource };
}

async function openEditor(page: Page, text = RICH_TEXT) {
  await page.goto("/admin/contents/edit");
  const { editor } = findPanel(page);
  await expect(editor).toBeVisible({ timeout: 30_000 });
  await editor.click();
  await editor.fill(text);
}

async function openFind(page: Page, query: string) {
  await page.keyboard.press("Control+f");
  const fp = findPanel(page);
  await expect(fp.panel).toBeVisible();
  await fp.query.fill(query);
  return fp;
}

/** 把光标放到编辑区文档开头:点编辑区垂直中部聚焦(避开右上角查找面板),连按上箭头到首行再 Home。
 *  Ctrl+Home 在该 contenteditable 内不生效,全选后输入又会整体替换,故用方向键。 */
async function goToDocStart(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + 10, box.y + box.height / 2);
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Home");
}

test.describe("编辑器查找替换", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!(await loginAdmin(page.request)), ADMIN_SKIP_MSG);
  });

  test("查找:Ctrl+F 聚焦查找框,默认忽略大小写,Aa 切换,Enter 导航", async ({ page }) => {
    await openEditor(page);
    await page.keyboard.press("Control+f");
    const { panel, query, counter, richMarks } = findPanel(page);
    await expect(panel).toBeVisible();
    // 焦点直接落在查找框,无需再点
    await expect(query).toBeFocused();

    await query.fill("Hello");
    await expect(counter).toHaveText("1/3");
    await expect(richMarks).toHaveCount(3);

    await panel.getByRole("button", { name: "区分大小写" }).click();
    await expect(counter).toHaveText("1/2");
    await panel.getByRole("button", { name: "区分大小写" }).click();
    await expect(counter).toHaveText("1/3");

    await query.press("Enter");
    await expect(counter).toHaveText("2/3");
    await query.press("Shift+Enter");
    await expect(counter).toHaveText("1/3");

    // 清空查询 → 计数归零且富文本高亮全部消失
    await query.fill("");
    await expect(counter).toHaveText("0/0");
    await expect(richMarks).toHaveCount(0);
  });

  test("查找:输入法候选词上屏后立即触发搜索", async ({ page }) => {
    await openEditor(page, "你好世界 hello");
    const { query, counter, richMarks } = await openFind(page, "x");
    await expect(counter).toHaveText("0/0");

    // Playwright 无法驱动真实 IME,按浏览器的合成事件序列模拟:compositionstart → 组词 input → compositionend
    await query.evaluate((el: HTMLInputElement) => {
      const fire = (type: string, init: InputEventInit & CompositionEventInit = {}) => {
        const Ctor = type.startsWith("composition") ? CompositionEvent : InputEvent;
        el.dispatchEvent(new Ctor(type, { bubbles: true, ...init }));
      };
      fire("compositionstart");
      el.value = "ni";
      fire("input", { isComposing: true });
      el.value = "你好";
      fire("input", { isComposing: true });
      fire("compositionend", { data: "你好" });
    });
    // 组词期间不查,候选词上屏后按「你好」查到 1 处并高亮
    await expect(query).toHaveValue("你好");
    await expect(counter).toHaveText("1/1");
    await expect(richMarks).toHaveCount(1);
  });

  test("替换:字面插入不解析 HTML,替换后停在下一处,替换框 Enter 可替换", async ({ page }) => {
    await openEditor(page);
    const { editor, query, replace, counter, button } = await openFind(page, "Hello");
    await query.press("Enter");
    await expect(counter).toHaveText("2/3");

    // Tiptap insertContent 会把字符串当 HTML;这里必须按字面插入
    await replace.fill("<b>&amp;</b>");
    await button("替换").click();
    await expect(counter).toHaveText("2/2");
    const text = await editor.innerText();
    expect(text).toContain("<b>&amp;</b>");
    expect(text.startsWith("Hello world.")).toBe(true);

    // 替换框回车 = 替换当前(第 2 处)
    await goToDocStart(page, page.locator(".ProseMirror").first());
    await replace.focus();
    await replace.fill("X");
    await replace.press("Enter");
    await expect(counter).toHaveText("1/1");
    expect(await editor.innerText()).toContain("again. X WORLD.");
  });

  test("编辑后匹配自动重算,替换仍命中正确位置", async ({ page }) => {
    await openEditor(page);
    const { editor, replace, counter, richMarks, button } = await openFind(page, "target");
    await expect(counter).toHaveText("1/1");

    // 在匹配之前插入文字,匹配的文档位置整体后移;不重算就会替换到别的文字上
    await goToDocStart(page, page.locator(".ProseMirror").first());
    await page.keyboard.type("XX ");
    await expect(richMarks).toHaveCount(1);
    await expect(counter).toHaveText("1/1");

    await replace.fill("R");
    await button("替换").click();
    const text = (await editor.innerText()).replace(/\n+/g, " ");
    expect(text).toBe("XX Hello world. Hello again. hello WORLD. R.");
    await expect(counter).toHaveText("0/0");
    await expect(button("替换")).toBeDisabled();
    await expect(button("全部替换")).toBeDisabled();
  });

  test("关闭面板清空高亮并把焦点还给编辑器", async ({ page }) => {
    await openEditor(page);
    const { panel, counter, richMarks } = await openFind(page, "Hello");
    await expect(richMarks).toHaveCount(3);
    await expect(counter).toHaveText("1/3");

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(richMarks).toHaveCount(0);
    await expect(page.locator(".ProseMirror").first()).toBeFocused();
  });

  test("面板:编辑器里拖选文字经过面板不会把面板拖走;持久化位置越界时打开会被拉回可视区", async ({ page }) => {
    await openEditor(page);
    const { panel } = await openFind(page, "Hello");

    const styleBefore = await panel.getAttribute("style");
    const panelBox = (await panel.boundingBox())!;
    const editorBox = (await page.locator(".ProseMirror").first().boundingBox())!;
    await page.mouse.move(editorBox.x + 20, editorBox.y + 10);
    await page.mouse.down();
    await page.mouse.move(panelBox.x + panelBox.width / 2, panelBox.y + panelBox.height / 2, { steps: 8 });
    await page.mouse.up();
    expect(await panel.getAttribute("style")).toBe(styleBefore);

    // 模拟在更大窗口里拖到右下角后换到小窗口:历史坐标越界,重新打开必须 clamp 回容器内
    await page.evaluate(() => localStorage.setItem("markdown-editor:find-panel-pos", JSON.stringify({ left: 5000, top: 5000 })));
    await page.reload();
    await expect(page.locator(".ProseMirror").first()).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Control+f");
    await expect(panel).toBeVisible();
    const inView = await page.evaluate(() => {
      const r = document.querySelector(".find-panel")!.getBoundingClientRect();
      const c = document.querySelector(".find-panel")!.parentElement!.getBoundingClientRect();
      return r.left >= c.left && r.right <= c.right && r.top >= c.top && r.bottom <= c.bottom;
    });
    expect(inView).toBe(true);
  });

  test("富文本:跨加粗的词可命中,重叠匹配按非重叠计数,全部替换一步撤销", async ({ page }) => {
    await openEditor(page, "");
    const { editor, query, replace, counter, richMarks, button } = findPanel(page);
    await editor.press("Control+Home");
    await page.keyboard.type("Hel");
    await page.keyboard.press("Control+b");
    await page.keyboard.type("lo");
    await page.keyboard.press("Control+b");
    await page.keyboard.type(" world aaa");

    await openFind(page, "Hello");
    await expect(counter).toHaveText("1/1");
    // inline 装饰按文本节点分段绘制，跨 mark 的一个匹配会画成多段
    expect(await richMarks.count()).toBeGreaterThan(0);

    await query.fill("aa");
    await expect(counter).toHaveText("1/1");
    // ProseMirror history 会把 newGroupDelay(500ms) 内的相邻事务并成一步,等一下让全部替换独占一步撤销
    await page.waitForTimeout(600);
    await replace.fill("b");
    await button("全部替换").click();
    expect((await editor.innerText()).replace(/\n+/g, " ")).toContain("world ba");

    await editor.click();
    await page.keyboard.press("Control+z");
    await expect(editor).toContainText("aaa");
  });

  test("源码模式:当前匹配有高亮,Enter 导航,编辑后替换正确,全部替换,关闭后高亮隐藏", async ({ page }) => {
    await openEditor(page);
    await page.getByText("Markdown", { exact: true }).click();
    const { mdSource, query, replace, counter, mdMarks, panel, button } = findPanel(page);
    await expect(mdSource).toBeVisible();
    await expect(mdSource).toHaveValue(RICH_TEXT);

    // 默认忽略大小写:Hello / Hello / hello 共 3 处
    await openFind(page, "Hello");
    await expect(counter).toHaveText("1/3");
    await expect(mdMarks).toHaveCount(3);
    await expect(page.locator(".md-mirror mark.find-match-current")).toHaveCount(1);

    await query.press("Enter");
    await expect(counter).toHaveText("2/3");

    // 匹配前插入文字后替换,必须命中第 2 个 Hello 而不是偏移后的别的字符
    await goToDocStart(page, mdSource);
    await page.keyboard.type("Q ");
    await expect(counter).toHaveText("2/3");
    await replace.fill("R");
    await button("替换").click();
    await expect(mdSource).toHaveValue(/^Q Hello world\. R again\. hello WORLD\. target\.$/);
    // 替换后当前项停在紧随其后的下一处(第 2 个 hello)
    await expect(counter).toHaveText("2/2");

    // 默认忽略大小写:world / WORLD 都算
    await query.fill("WORLD");
    // 当前项沿用重算前的位置 → 停在后面的 WORLD
    await expect(counter).toHaveText("2/2");
    await replace.fill("W");
    await button("全部替换").click();
    await expect(mdSource).toHaveValue(/^Q Hello W\. R again\. hello W\. target\.$/);
    await expect(counter).toHaveText("1/2");

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(page.locator(".md-mirror")).toBeHidden();
    await expect(mdSource).toBeFocused();
  });
});
