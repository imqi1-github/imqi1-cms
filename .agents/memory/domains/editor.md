---
name: domain-editor
description: Tiptap link/markdown 往返、编辑器高度与回写、markdown 渲染细节、admin 自动保存与确认弹窗
metadata:
  type: project
---

# 编辑器与 Markdown：Tiptap / MarkdownEditor / admin 表单

> 何时读：改 Tiptap 扩展、MarkdownEditor、markdown 渲染、admin 表单/弹窗/自动保存前。

## 本域索引
- **容器识别正则单一来源在 shared/markdown-containers.ts** — app/utils/markdownSplit 与 server/utils/markdownToPlainText 都从这导入 CONTAINER_NAME/OPEN/CLOSE/FENCE；改 `:::` 语法只改这一处


- **Tiptap Link 禁止自动加链接** — inclusive 是 schema 静态字段，必须 Link.extend({inclusive:()=>false})；链接 mark 只能显式创建（autolink/linkOnPaste/markdownLinks 与 linkify 全关）；弹窗要有「移除链接」入口
- **Tiptap markdown 往返四坑** — ① Image 须 configure({inline:true})；② 测往返别用 setContent（会绕过 splitMarkdown 损坏 ::: 容器），走 loadMarkdown；③ CodeBlock 改 language 用 NodeView extend；④ handlePaste 必须 sync（async 会被当 truthy 跳过默认粘贴）
- **MarkdownEditor 固定高度+内部滚动** — 根固定高度 flex-col + editorHeight 拖拽持久化（默认 720），编辑区 flex-1 overflow-auto 内部滚动；工具栏在 flex 头部天然固定，无需 sticky/fixed
- **Markdown编辑器保存成功但界面回退** — MD 输入→保存成功但编辑器回编辑前内容：过期 tiptap doc 经 emitMarkdown 回写覆盖 model；修复 = editor→model 回写仅在富文本模式生效 + flush 包 try/catch
- **markdown 行内链接域名图标** — 已知域名的行内链接在文本前插空 span 图标（CSS mask + currentColor）；扩展 LINK_CHIP_DOMAINS 须具体子域排父域前（mp.weixin.qq.com 会错配成 tencent）
- **表格转置羽化溢出检测测滚动容器** — 判「可否横滚」必须测滚动容器 wrapper（wrap.scrollWidth>clientWidth），测内层 table 永远判不出 ⇒ 羽化渐变永不触发
- **后台编辑器自动保存+CSRF防丢** — 自动保存统一走 useEditorAutosave（Ctrl+S / 2s 空闲自动存）；CSRF token 1h 过期是长编辑保存 403 主因 ⇒ 每次保存前调 /api/csrf/token 刷新；401/403 落 localStorage 备份并提示重登
- **MarkdownEditor 查找替换三坑** — Tiptap `insertContent(字符串)` 会按 HTML 解析（替换纯文本必须 `tr.replaceWith` + `schema.text`）；匹配位置是文档绝对偏移，内容变化后必须重算再替换；源码 textarea 高亮用 `text-transparent` 镜像层 + `scrollbar-gutter: stable` 对齐折行
- **admin 确认弹窗走 useConfirm** — 统一 useConfirm() + 全局 `<ConfirmDialog/>`（挂 AdminLayout），禁原生 confirm/alert；await confirm({...}) 返回 Promise<boolean>
- **正文图片 wrapper 不复制 markdown-image 类 + 描边用 inset outline** — wrapper 复制 img 的 `markdown-image` 类会被 `.markdown-image` 的 display/width 规则反噬（小图撑满整宽）；border 占盒尺寸让超宽图两侧裂缝，改 outline 不占布局且压在图片之上

## Tiptap Link 禁止自动加链接

后台 MarkdownEditor.vue 链接编辑配置（2026-09-08 全量关闭自动加链接）：

**① inclusive 是 schema 级静态字段，非 options**：`@tiptap/extension-link` 把 `inclusive()` 写死成 `() => this.options.autolink`（默认 true）。`inclusive:true` 语义=光标停在 mark 边界时新输入字符继续继承该 mark → 用户建好链接后光标停链接末尾继续打字，新字全被自动套 link mark，"无法切回普通文本"。`@tiptap/core` 在 `schemaField` 里走 `getExtensionField(extension,"inclusive")` 只读 extension field，**不读 options**，故 `Link.configure({inclusive:false})` 无效。必须 `Link.extend({inclusive:()=>false}).configure({...})`，并 StarterKit `link:false` 关内置避免重复。

**② 已应用链接无"取消"入口**：旧弹窗仅「取消/确定」两按钮，url 留空点确定静默 no-op。修：弹窗加「移除链接」按钮（destructive，仅 `activeFlags.link` 真时显，走 `ed.chain().focus().unsetLink().run()`）；confirmPrompt 里 url 为空也走 unsetLink（确定即取消）；placeholder 提示"留空并确定可移除链接"。Link 扩展自带 commands: setLink/toggleLink/unsetLink（unsetLink 内部 `unsetMark(name,{extendEmptyMarkRange:true})`）。

**③ 用户强原则：链接 mark 只能显式创建（工具栏 / 快捷键 / 弹窗），禁止一切自动加规则**。Link.configure 三个 input/paste rule 全关：
   - `autolink: false` —— 输入 https:// / www. / a.com 等不再自动套 link mark
   - `linkOnPaste: false` —— 粘贴纯 URL 不再自动转链
   - `markdownLinks: false` —— 输入 `[t](u)` 不再自动转链（markdown→富文本的转换仍由 Markdown.setContent 走 markdown-it 完成，**双向保真保留**）
Markdown.configure 同步：
   - `linkify: false` —— markdown-it 不再把裸 URL（`a.com`、`https://x`）识别为链接（这是「富文本 unsetLink 后切回 md 又带 [t](u)」的根因：残留 URL 被 linkify 自动识别为链接，再切回富文本又冒出来）
   - `transformPastedText: false` —— 粘贴纯文本不再当 markdown 解析（避免 `[t](u)`、`**t**` 这类被静默转 mark）
   - `transformCopiedText: true` —— 保留（用户复制富文本到外部 markdown 编辑器时仍按 markdown 序列化；这是显式复制动作而非自动加 mark）

**④ 显式 markdown 输入规则保留**：`**t**` → bold / `*t*` → italic / `# t` → h1 / `- t` → ul / `1. t` → ol / ` ``` t ``` ` → code / `> t` → blockquote —— 这些是用户主动输 markdown 语法触发的，不算"自动加"，与 `[t](u)` → `<a href>` 一起作为**显式 markdown 双向转换**保留。

**⑤ unsetLink 后 markdown 不再带 `[t](u]` 是天然的**：prosemirror-markdown 的 link mark 序列化是 mark 驱动的（`marks.link.open` 写 `[`、`close` 写 `](href)`），mark 不存在就不输出。前置：必须先关掉 linkify（③第二条），否则残留裸 URL 会被 markdown-it 反向识别回 `<a>`。

呼应 `domains/editor.md` 的「Tiptap markdown 往返四坑」（同编辑器）；验 Nuxt 改动流程见 [[post-change-lint-chain]]。

## Tiptap markdown 往返四坑

`app/components/MarkdownEditor.vue`（textarea→Tiptap，v-model 仍是 markdown 字符串）的往返与渲染坑：

1. **`@tiptap/extension-image` 在 v3 默认 block 级**（`inline:false` → group:'block'）。独立 `![img](url)` 解析后成为 doc 的直接 block 子节点，而 tiptap-markdown 序列化器对顶级 block 图片**不加空行分隔** → 和相邻段落挤到同一行（`![img](url)首页`）。修：`Image.configure({ inline: true })`，让图片行内落进段落（与服务端 markdown-it 把独立图片渲染成 `<p><img></p>` 一致）。

2. **测往返保真必须走组件真实的 `loadMarkdown` 路径，别用 `editor.commands.setContent(fullMd)`**。tiptap-markdown 的 Markdown 扩展**覆盖了 setContent**：对字符串 content 先 `parser.parse(content)`（整串当 markdown 解析），会绕过本编辑器的两段式 `splitMarkdown`（`:::` 容器本应作原子 CustomContainer 存 raw、永不进解析器）→ 容器被 markdown-it 的 linkify/autolink 损坏（`https://x` → `<https://x>`、`imqi1.com` → `[imqi1.com](http://imqi1.com)`、每行尾加 `\`）。读编辑器输出要用真实加载后的 `editor.storage.markdown.getMarkdown()`，或浏览器里 walk `el.__vueParentComponent`（`.ProseMirror` 是 PM 建的、无该字段，要往上找祖先）拿 `editor`。

3. **StarterKit 自带 CodeBlock 能保留 language 但没有修改入口**：v3 的 `@tiptap/extension-code-block` parseHTML 从 `<code class="language-js">` 提取语言（`languageClassPrefix:'language-'`），renderMarkdown 输出 ` ```js `，往返**不丢**语言；但 `addCommands` 只有 setCodeBlock/toggleCodeBlock，**没有任何设置语言的命令** → textarea 时代能直接改 ``` 后的语言标记，迁 Tiptap 后代码块整体化、语言看不见也改不了。修：扩展 `app/components/markdown-editor/extensions/CodeBlockLowlightWithLang.ts` —— `CodeBlockLowlight.extend({ addNodeView(){ return VueNodeViewRenderer(CodeBlockNodeView) } }).configure({ lowlight: createLowlight(common) })`，**只覆盖 addNodeView**，parseHTML/renderHTML/parseMarkdown/renderMarkdown/input rule（```js<Enter> 自动识别）/快捷键全保留；tiptap-markdown 往返不受 NodeView 影响（序列化走 schema 不走 DOM，lowlight 走 DOM decoration）。StarterKit 用 `configure({codeBlock:false})` 关内置。NodeView（`markdown-editor/CodeBlockNodeView.vue`）用 `NodeViewWrapper as="pre"`（仍是 pre，匹配 `.ProseMirror pre` 全局样式）+ 右上角 absolute 一个**普通文本 `<input>`**（`@mousedown.stop` 防 ProseMirror 抢焦点），`NodeViewContent as="code"` 作 contentDOM；input 双向绑 `node.attrs.language`，空串↔null（**null 才序列化成无语言 ` ``` `**，空串不行）。

   **编辑态语法高亮（lowlight）**：`CodeBlockLowlight` 只覆写 `addOptions/addProseMirrorPlugins`（注入用 `Decoration.inline` 给 token 画 `<span class="hljs-xxx">` 的插件），**没有 addNodeView** ⇒ 在它上面 `.extend({ addNodeView })` 叠加语言输入框二者共存无冲突。高亮走 decoration **不碰文档模型**，节点名仍是 codeBlock、language 属性照旧，**markdown 往返零差异**。lowlight 实例用 `createLowlight(common)` 注册 37 种常见语言；未注册语言编辑器纯文本、前台仍由 Shiki 高亮。token 类名带 `hljs-title` + 裸 `function_`/`class_`（**第二段无 hljs- 前缀**），`.hljs-title` 选择器即命中。配色复用 `app/shiki/island_{light,dark}.ts` 保持编辑态与前台一致。

   **可接受的往返差异**（plan 容差内、渲染等价）：表格列对齐空格压成 compact、表格分隔符 `|-------|`→`| --- |`、裸域名被 linkify（服务端也 linkify:true，渲染同）、代码块尾空行被 trim、`-` 单元格 → `\-`。**容器（`:::`）部分必须 0 差异（字节级）**。

4. **`editorProps.handlePaste` 必须是同步函数（返回 `boolean|void`），绝不能 `async`**。Tiptap 把 editorProps 原样展开进 `new EditorView()`；ProseMirror 粘贴路径 `doPaste` 用 `if (view.someProp("handlePaste", f => f(view, event, slice))) return true` 判断——`someProp` 同步取返回值，async 函数同步返回的是 **Promise**（恒 truthy）→ `doPaste` 立即 return、**跳过默认粘贴事务** ⇒ 普通文本/非图片粘贴**全失效**（只有图片路径因同步调了 `event.preventDefault()`+手动 insert 而能用，掩盖了 bug）。修：签名 `function handlePaste(view, event): boolean`，非图片同步 `return false` 放行默认，图片同步 `preventDefault()` + `return true`，再 `void uploadPastedImages(...)` fire-and-forget 跑异步上传。配套两点：① 粘贴先插 `src:"uploading"` 占位时加 `suppressEmit` 闸门挂起防抖 `emitMarkdown`，`finally` 里立即 `writeMarkdownOut()` flush 最终态，否则占位 URL 会被中间态写回 model（父组件窗口内保存就落库）；② `item.getAsFile()` 返回 null 要调 `removePlaceholder(ed, uploadId)` 清占位，否则孤儿坏图残留。

5. **图片段落底部异常大间隙（渲染坑，非往返）**：`Image.configure({inline:true})` 的图片段落 DOM 是 `<p><img><img.ProseMirror-separator><br.ProseMirror-trailingBreak></p>`。Tailwind preflight 给 img 设 `display:block` → 图片独占行；同段的 `.ProseMirror-separator`（0 宽 inline 占位 img，光标桥）和 `.ProseMirror-trailingBreak` 被挤到图片下方**独占一整行行高（line-height 28.8px）** → 图片与下方元素出现 ~45px 异常间隙（正常 p+p 仅 16px margin）。排查提示：`<br>` 行框高度由父 line-height 决定、设 BR 自身 `line-height:0` 无效（实测仍 22px），只能 `display:none`。难点：prosemirror-view 注入了 `img.ProseMirror-separator{display:inline!important}`，普通 scoped CSS 被压制；必须 `.markdown-editor :deep(.ProseMirror p:has(> img) .ProseMirror-separator, ...trailingBreak){display:none!important}`——scoped 特异性 0,5,1 > 其 0,1,1，!important 平局后比特异性胜。`:has(> img)` 限定只动图片段落，纯文字/空段落的占位保留（空段落需 trailingBreak 维持最小高度，否则光标看不见）。

相关：`domains/nuxt.md` 的「cn 是纯 clsx 无 tailwind-merge」、`domains/editor.md` 的「MarkdownEditor 固定高度+内部滚动」、`domains/editor.md` 的「Markdown编辑器保存成功但界面回退」

## MarkdownEditor 固定高度+内部滚动

`app/components/MarkdownEditor.vue` 的布局与工具栏方案：

### 根固定高度 + 编辑区内部滚动

根 div 是 `flex flex-col` + `:style="{ height: editorHeight + 'px' }"`（**不是** `h-[calc(100vh-200px)]`）：底部拖拽手柄调整高度并持久化 **localStorage**（`EDITOR_HEIGHT_KEY="markdown-editor:height"`，默认 720 / min 320 / max 3000；SSR 与客户端首帧取默认值避免 `:style` 水合 mismatch，`onMounted` 再读 localStorage 覆盖）。内层 `flex min-h-0 flex-1 flex-col`，编辑区 `min-h-0 flex-1 overflow-auto`。长内容在编辑区**内部滚动**（`scrollTop` 真实变化），整页不再被撑高。

⚠️ 早期 `h-full` 高度链断（两个调用方 `edit.vue` 外层 `Card.overflow-hidden > CardContent.p-0 > ...` 全无固定高度）⇒ 编辑区 `overflow-auto` 不触发、`scrollTop` 恒 0，滚动跑到 window 层。

固定高度 offset `200px` ≈ admin header(h-14=56) + main p-6(24) + TabsList(~40) + TabsContent mt-6(24) + border。

### 工具栏在 flex 头部天然固定，无需 sticky/fixed

工具栏是编辑器根 flex 的第一子、编辑区是第二子；只有编辑区 `overflow-auto` 滚 ⇒ 工具栏永远钉在编辑器顶。**不要 `position: sticky`**（会被 `Card.overflow-hidden` 祖先截成相对它的无效 sticky——overflow:hidden 是 scroll container 但自身不滚），更不要 fixed + 视口坐标 + scroll/resize 监听。

**三个叠加坑（缺一就「下一行溢出」）**：

1. 工具栏 div 必须带 `shrink-0`（`flex shrink-0 flex-wrap items-center gap-1 border-b bg-muted/30 p-2`），否则在 flex-col 父里被编辑区 `flex-1` 压缩（clientH<scrollH），第二行按钮被挤出工具栏叠到编辑区。
2. 工具栏 Separator（vertical）受 reka 组件内置 `data-[orientation=vertical]:h-full` 控制，该规则特异性 **0,2,0**（class+attr）压过传入的 `h-5/h-6`（0,1,0）⇒ 分隔线撑成容器全高、撑破 flex-wrap 多行工具栏。修：scoped CSS `.markdown-editor :deep([data-slot=separator][data-orientation=vertical]){height:1.5rem}`（0,4,0 钉回 24px）。这是 `domains/nuxt.md` 的「cn 是纯 clsx 无 tailwind-merge」 的进阶：data-attr variant 不只是源序问题，其 attr selector 本身就把特异性抬到 0,2,0，普通 h-X 赢不了，只能 scoped CSS 兜底。
3. 工具栏按钮用 `size="icon-sm"`（=size-8，32px），别写 `size="icon" class="size-8"` —— clsx 不去重，size-9 与 size-8 并存，Tailwind 源序 size-9 赢 → 36px（每个图标「占两格高」）。

### 表格上下文切换工具栏内容

同一条工具栏里 `<template v-if="activeFlags.table">表格组</template><template v-else>常规组</template>` 整体替换。表格组 = 行（上方/下方/删行）+ 列（左侧/右侧/删列）+ 表头行/合并/拆分/删除表格；`activeFlags.table` 由 `syncState` 刷（`ed.isActive("table")`，事务后同步）。

**双工具栏**：工具栏抽成子组件 `app/components/markdown-editor/EditorToolbar.vue`（显式 import，不靠 Nuxt 自动导入；props: actions/activeFlags/canUndo/canRedo/canMergeCells/canSplitCell/uploading/side:'top'|'bottom'），MarkdownEditor 顶部（border-b）+ 底部（border-t）各渲染一份。actions 是父组件闭包对象（各函数内引用 `editor.value`，引用稳定），activeFlags 等是 ref→prop ⇒ 两份共享同一组响应式数据，光标进表格时两份同步切到表格行列操作；链接/图片/表格弹窗仍由父组件持有、全局只渲染一次（两个工具栏的按钮都触发同一组 promptXxx）。父级 scoped 规则 `.markdown-editor :deep([data-slot=separator][data-orientation=vertical])` 对子组件内 Separator 仍生效（`:deep` 跨子组件，只要祖先 `.markdown-editor` 带父级 data-v），无需在子组件重写。

### 命令执行会 scrollIntoView

`editor.chain().focus().setImage({...}).run()` 等 —— `.focus()` 与大多数 chain 命令默认 `scrollIntoView:true`，会把 `.overflow-auto` 编辑区滚到选区/顶部。后果：点图片（`handleClickOn` 设 NodeSelection + 开弹窗）→ 编辑 src/alt → 点确定，弹窗关闭瞬间编辑区**滚回顶部**，用户刚看着的图片跑出视野。

**修法**：由全局 `watch(promptState.open)` 保存 `savedScrollTop` + 关闭时 rAF 恢复 `.overflow-auto` 的 scrollTop（MarkdownEditor.vue:301-322，注释明确 setImage 的滚动由该 rAF 覆盖）。`.run()` 同步派发事务、scrollIntoView 在派发期间同步发生，所以 restore 紧跟 `.run()` 之后即可拦住。

**验证**：合成点击（`img.click()`/`dispatchEvent`）触发不了 ProseMirror 的 `handleClickOn`（需 trusted 事件 + mousedown→mouseup→click 完整序列）；但工具栏图片按钮（`@click="actions.image"`）走**同一个** `confirmPrompt` 图片分支，Vue 的 `@click` 能被合成 click 触发 ⇒ 用这条路径端到端验 scrollTop 保真（setScroll 1000→确定→after 仍 1000）。注意 Vue DOM 更新异步：点击后 `querySelector('[role=dialog]')` 要 `await setTimeout` 等下一拍才找得到。

相关：`domains/editor.md` 的「Tiptap markdown 往返四坑」、`domains/editor.md` 的「Markdown编辑器保存成功但界面回退」

## Markdown编辑器保存成功但界面回退

后台 Markdown 编辑器「输入→保存→content 没保存」的坑(2026-08-31 排查):

**症状**: 纯用 Markdown 编辑器输入,点保存 → 绿色「保存成功」toast,但编辑器(或编辑前内容)回退。new/edit 都复现。注意:此时 PUT 请求体**确实带新内容**、服务器 200、DB **确实存了**,只是编辑器 UI 回退——用户误判为「没保存」。

**根因**: MD 模式下打字只更新 `model`(textarea v-model),**旧 tiptap doc 仍是编辑前内容**(MD 打字不同步进 tiptap)。保存后 `emitMarkdown`(onUpdate 150ms 防抖,`MarkdownEditor.vue` 的 `writeMarkdownOut`)把**过期 tiptap 内容写回 model** → 覆盖成编辑前。onBeforeUnmount 的 `writeMarkdownOut` 同理。

**修复**: ①`emitMarkdown` 加 `if (viewMode.value !== "rich") return;`(md 模式禁止 editor→model 回写);②onBeforeUnmount 改为 `if (suppressEmit.value || viewMode.value !== "rich") return;`(只在富文本冲刷);③flush 的 md 分支同步 `model.value = ta.value` 时也更新 `lastEmitted.value`;④父页 `saveContent`/`savePage` 的 `await flush()` 包进 try/catch(它在 try 之外,flush 一旦抛/挂死会静默中止保存无提示)。

**联动仍正常**: 切换 md↔rich 的 `watch(viewMode)` 里的 `writeMarkdownOut`(rich→md 播种)/`loadMarkdown`(md→rich)是显式意图调用,不受上述 guard 影响;实测 md→rich 能看到 MD 输入内容。

**`writeMarkdownOut()` 自身无 viewMode 守卫**,任何调用点都必须先保证处于 rich 模式:md 模式粘贴图片的 `uploadPastedImagesToMarkdown` finally 曾误调它,tiptap doc 停在切 tab 前的旧内容,把 `mdInsertText` 刚写进 textarea 的 `![]()` 连同 md 输入整体覆盖(上传成功但 markdown 消失)。md 路径的 model 由 textarea v-model / `mdInsertText` 直接写入,不需要回写;md 粘贴的 File 要在 paste 事件同步期 `getAsFile()` 取好再 await 上传。回归 e2e:`test/e2e/admin/editor-paste-image.spec.ts`。

**测试注意**: 复现必须是「全新加载文章页面后的第一次保存」(时灵时不灵),同页第二次可能不复现。相关 `domains/editor.md` 的「Tiptap markdown 往返四坑」。

## markdown 行内链接域名图标

`server/utils/markdown.ts` 的 `md.renderer.rules.link_open` 里,对已知域名的 markdown 行内链接,在文本前插入一个空 `<span class="markdown-link-icon markdown-link-icon--<slug>" aria-hidden="true"></span>`。**链接本身不加 class**,保持普通超链接外观(蓝色、hover 下划线);只多一个左侧域名图标。图标走 span 的 CSS `mask`+`currentColor`(随文字色),零客户端 JS。样式在 `app/pages/content/[category]/[slug].vue` 与 `app/pages/agreement.vue` 各一份 scoped `.markdown-body :deep(.markdown-link-icon)`(两页都消费 `renderMarkdown`)。图标在 `public/icons/{github,gitee,baidu,google,qq/tencent,wechat,mozilla,npm}.svg`(simple-icons 单路径剪影)。已启用域名(GitHub/Gitee/百度/谷歌/腾讯QQ/微信/Mozilla-MDN/npm)。CSP `img-src 'self' data: https:` 放行 same-origin 图标;`style-src 'unsafe-inline'` 放行内联样式。

**Why 不用 iconify 类**:参考站(blog.zhilu.site)用 `span.iconify.i-ri:...` CSS 图标类,但本仓库走 `@nuxt/icon`(inline SVG,不加载 iconify CSS),`iconify` 类在 `v-html` 里会是空 span。故复刻「左侧图标」结构,图标用 mask 实现;命名也不沿用对方的 z-link/domain-icon,用自有 `markdown-link-icon`。

**⚠️ 域名匹配排序坑(2026-08-27 实测抓到的真 bug)**:`getLinkChipDomain` 用 `host.endsWith("." + host)` 后缀匹配,数组里**更具体的子域名必须排在父域名之前**。若 `qq.com` 排在 `weixin.qq.com`/`wx.qq.com` 前,`mp.weixin.qq.com` 会因 `endsWith(".qq.com")` 先命中 tencent,微信链接拿到腾讯图标。正确顺序 = wechat(weixin.qq.com/wx.qq.com)→ tencent(qq.com/tencent.com)。新增域名同理:同域子域名(如 www./gist./mp.)靠后缀匹配自动命中,但跨产品子域(weixin.qq.com vs qq.com)必须显式分 slug 且具体者在前。

**How to apply**: 扩展 `LINK_CHIP_DOMAINS` 时,先列子域(product),再列父域;顺序一旦混乱,起 dev 用带该子域的真实 URL 验证渲染出的 `--<slug>` class。`:::repo` 仓库卡片走 Vue 组件、不走 link_open,不会被加图标。

## 表格转置羽化溢出检测测滚动容器

`app/composables/useMarkdownTableTranspose.ts` 的 `syncScrollAttrs` 决定 `.markdown-table-wrap` 是否可横滚并同步 `data-at-left/right`(CSS 据此给左右 24px 羽化 mask,见 `MarkdownBody.vue` `:deep(.markdown-table-wrap)`)。

**坑**:溢出检测原来写 `inner.scrollWidth > inner.clientWidth + 1`,`inner = wrap.firstElementChild`(内层 `<table>`)。表格转置后 CSS `.markdown-table-wrap > table[data-table-transposed] th,td { min-width:8rem }` 让表格填满自身盒 → `table.scrollWidth≈table.clientWidth` → **永远判不出"横向溢出"** → `data-table-scrollable/at-left/at-right` 恒不设置 → `[data-at-left="false"]` 的羽化渐变永不触发,可横滚的宽表看不到羽化(2026-09-07 修复)。

**修法**:溢出与否以**滚动容器 wrapper 自身**为准:

```js
const overflow = wrap.scrollWidth > wrap.clientWidth + 1;
```

wrapper 才是 `overflow-x:auto` 的滚动体;`wrap.scrollLeft/clientWidth/scrollWidth` 本就用 wrapper,唯独溢出检测误用了 `inner`。`inner` 仅保留 `if(!inner)` 空壳守卫。

**验证**:协议页 /agreement 表格窄屏 390px:`wrap.scrollWidth=897 > clientWidth=340`;滚到中间 `data-at-left=false 且 data-at-right=false` 两侧羽化;两端单侧羽化。桌面宽表(铺满容器 + overflow)同理由 wrapper 判,不误触。

**相联**:表格滚动条默认隐藏/悬停显示同 `MarkdownBody.vue` 该块(`scrollbar-width:none` + `::-webkit-scrollbar{display:none}`,悬停 `thin`),与代码块惯例一致。关联 `domains/editor.md` 的「Tiptap markdown 往返四坑」。

## 后台编辑器自动保存+CSRF防丢

后台文章/页面编辑器（`admin/contents/edit.vue`、`admin/pages/edit.vue`）统一接入 **`app/composables/useEditorAutosave.ts`**，提供：
- Ctrl/Cmd+S 保存；停笔 2s 自动保存（`getIdleMs`），连续打字兜底 60s（`maxIntervalMs`）；自动保存静默、非 toast，状态经 `saveStatus` 显示在右侧保存按钮下的内联指示。
- **自动保存仅限已有内容（有 cid）**；新建（无 cid）只在手动保存时 POST，创建后纳入自动保存。
- `saveContent`/`savePage` 已改为 `(source: "manual"|"autosave") => Promise<SaveResult>`：`source` 控制是否 toast（manual 弹、autosave 静默）；401/403 返回 `{status:"expired"}` 交给组合。

**为什么长编辑必 403（核心坑）**：CSRF token 存 `csrf_token` cookie，`setCsrfToken` 的 `maxAge = 60*60`（**1 小时**，见 `server/utils/csrf.ts`），而 `/api/csrf/token` 只在 token 缺失时新建、不旋转已有 token。编辑 >1h 后内存里的 `csrfToken` ref 过期，保存即 403「CSRF token 验证失败」。**根治 = 每次保存前调 `/api/csrf/token` 并覆盖 ref**（该接口在 cookie 过期后会下发新 token），`useEditorAutosave.refreshCsrf()` 已做。会话 7 天/被单端顶掉 → `getUser` 401。

**过期防丢**：401/403 → `serialize()` 备份到 `localStorage[recoveryKey]`（`imqi1-draft:content:<cid>` / `page:<cid>`），提示重新登录（`navigateTo({path:"/login",query:{to:route.fullPath}})`）；回编辑页 `checkRecovery()` 检测到更新的本地草稿询问恢复。备份键用**函数**（随 cid 变化），勿用固定字符串（新建后 cid 从 null→新 id）。

类型在 `app/types/composables/editor-autosave.ts`（独立文件）。

**加载态复用坑（闪烁/光标丢失根因）**：编辑页骨架屏是 `v-if="loading && isEdit"`，而 saveContent/savePage 原本保存时置 `loading.value=true` → 骨架屏成立 → MarkdownEditor 卸载 → 保存完再挂 → **闪烁+光标丢失**。手动保存偶发、自动保存每 2s 一次即高频闪烁。已拆：新增 `saving` ref（保存进行中，驱动按钮 disabled/文案），`loading` 只反映首次加载（骨架屏）。新增/复用此类"保存中的全局 loading"勿与骨架屏 loading 共用。自动保存有 `busy`/`saving` 守卫防并发。

## admin 确认弹窗走 useConfirm

后台所有"删除/清空/取消关联/批准拒绝"等二次确认，统一用 `useConfirm()` 组合式函数（`app/composables/useConfirm.ts`），不再用原生 `confirm()`/`alert()`。

**Why:** 用户要求确认弹窗全部改成 shadcn 风格、与 `admin/cache.vue` 的"一键清空全部缓存"弹窗一致（redix-vue Dialog）；原生 confirm() 阻塞线程、样式割裂、移动端体验差。2026-08-03 已把 13 个 admin 页面共 17 处原生 confirm() 全部迁移。

**How to apply:**
- 调用：`const { confirm } = useConfirm()`（Nuxt 自动导入），然后 `if (!await confirm({ title, description, variant: "destructive", confirmText, icon: "lucide:trash-2" })) return`。返回 `Promise<boolean>`，可直接 `await`，是原生 confirm() 的近 drop-in 替换（保留 `const confirmed = await confirm({...}); if (confirmed) {...}` 结构可最小化 diff）。
- 宿主 `<ConfirmDialog />` 已挂在 `AdminLayout.vue` 末尾（全局单例，`useState('confirm-dialog')`），勿在子页面重复挂载。
- 删除/清空用 `variant:"destructive"` + `lucide:trash-2`；批准用 `variant:"default"` + `lucide:check`；取消关联附件用 `lucide:unlink`。
- 新增 admin 写操作别再用 `confirm("...")`。类型见 `app/types/composables/confirm.d.ts`。
- 关联：[[public-api-explicit-field-whitelist]] [[admin-write-api-csrf-required]] 同属 admin 后台范式。

## MarkdownEditor 查找替换三坑

- **富文本「替换」不能用 `insertContent(字符串)`**：Tiptap 会把字符串当 HTML 解析（`<b>&amp;</b>` 变成真的加粗），与 `replaceAll` 的 `insertText` 行为不一致。纯文本替换统一走 `tr.replaceWith(from, to, [schema.text(part, marks)])`，换行拆 `hardBreak`；mark 从 `tr.doc.resolve(from).marks()` 继承，与手打一致。
- **matches 是文档绝对位置，内容一变就过期**：查找后用户继续输入，再点「替换」会改错文字。富文本在 `onUpdate`、源码在 `watch(model)` 防抖 `doFind`，替换前以最新 matches 为准（`replaceCurrent` 开头同步 `doFind` 一次，防抖窗口内点替换不能用过期位置）；重算时按原匹配 from（替换则用 from + 替换文本长度）重新定位当前项，避免跳回第一处。
- **富文本匹配按文本块拼接再查**：逐文本节点 `indexOf` 查不到跨加粗/链接 mark 的词；按 `node.isTextblock` 拼接（行内叶子节点用等长占位保证下标 = 文档偏移）后 inline Decoration 可跨 mark 绘制。计数须按非重叠匹配，否则与「全部替换」结果不一致。
- **源码 textarea 无法原生高亮**：用同字体/内边距的镜像层 `v-html` 画 `<mark>`，镜像文字 `text-transparent`（否则与 textarea 文字叠画变粗）、无匹配时输出空串；两者都设 `scrollbar-gutter: stable` 保证折行一致，textarea `@scroll` 同步镜像 scrollTop/Left；滚动到当前匹配直接取 `<mark>` 的 offsetTop。

## 正文图片增强 wrapper 布局

`app/composables/useMarkdownImages.ts` 把服务端 `<img class="markdown-image">` 替换为 `.markdown-image-container > .markdown-image-wrapper > img.markdown-image`，布局由 `MarkdownBody.vue` 的 `.markdown-image-wrapper` 规则控制：

- **wrapper 不能复制原 img 的 `markdown-image` 类**：服务端给真 `<img>` 加的 `markdown-image` 类被复制到 wrapper 后，wrapper 会命中 `.markdown-image { display:block; width:auto; height:100% }` 规则，语义上压过 wrapper 自己的 `display:flex` 与 `width:min(...)` 公式 → 小图被撑满整宽（如 400×300 变 900×675），超宽图两侧出现间隙。复制 className 时过滤掉 `markdown-image`，其它自定义类保留。回归单测：`test/unit/app/composables/useMarkdownImages.test.ts`。
- **wrapper 描边用 inset `outline`（`outline-offset:-1px`），不用 `border`**：`border:1px` 占盒尺寸，`aspect-ratio` 盒的内容高被扣 2px，超宽图按比例算出的宽度小于 wrapper 宽度，居中后左右各裂出 ~10px 间隙；`outline` 不参与布局且绘制在图片之上（inset `box-shadow` 会被填满的 `<img>` 盖住，看不见）。

