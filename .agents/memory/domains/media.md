---
name: domain-media
description: 实况照片解码与 Blob 缓存、页脚音乐与 aplayer、图片灯箱、媒体直链 CSP
metadata:
  type: project
---

# 媒体：LivePhoto / 页脚音乐 / 灯箱 / CSP

> 何时读：改 LivePhoto、useAudioPlayer、app/lib/aplayer、图片灯箱、meta/CSP 前。

## 本域索引

- **实况照片视频 Blob 全局缓存** — useLivePhoto 模块级缓存 + inflight 去重，文章页与灯箱共享；缓存独占所有权、组件永不 revoke，路由切换时 clearLivePhotoMediaCache()；返回的 imageUrl 供 stillSrc 同步读，别当死代码删；用惰性零拷贝 slice 避免冷路径整段拷贝
- **LivePhoto Firefox HEVC 降级** — 线上实况照片多为 single ftyp + HEVC，Firefox 不解；降级逻辑只在 LivePhoto.vue 一处；要 Firefox 能播需服务端转码接 compress 脚本
- **小程序实况照片点击播放** — mini 端 Motion Photo：拉整包扫 ftyp 切 MP4，`<video>` 覆盖静态图；H5 用 blob / 小程序 writeFile 临时文件，用 IS_H5 + 运行时 if 分流（勿双 return）
- **页脚音乐架构 useAudioPlayer** — 不用 APlayer，走 useAudioPlayer（原生 new Audio，detached 不入 DOM ⇒ querySelector('audio') 为 0 正常）；md:hidden/max-md:hidden 双实例
- **app/lib/aplayer 重构版三坑** — 模板 .art→.ts 丢 HTML 转义 ⇒ DOM XSS（模板加 escapeHtml，icons 勿转义）；异步歌词 XHR 竞态致切走再回永久 Loading（占位不入缓存 + destroy abort）；拖拽打啵需 pointercancel/blur 兜底
- **QQ音乐听歌数据拿不到** — 听歌排行/播放历史被锁 App 端，官方开放平台无个人接口，主流逆向项目也没有 ⇒ 只能歌单逆向+个人 cookie / Last.fm 中转 / 手动录 admin
- **图片灯箱 = 自研 top-layer dialog** — 渲染进原生 dialog+showModal；trigger 契约 data-lightbox（改名须四处一致）；启动清源站缓存保证旧 ISR 不残留
- **媒体直链 http 被 CSP 拦(Firefox)** — media-src/img-src 故意无 http:，网易云等直链在 Firefox 被 CSP + 混合内容双拦 ⇒ 连续失败停用页脚音乐；/api/meting 的 url/pic 重定向须升级 https
- **CDN 图片按需处理（EdgeOne 边缘函数）** — `shared/image-url.ts` 只处理本站 CDN 上无查询串/无 hash 的 jpg/png/webp，且 CDN 主机须命中 `imageOptimize.cdnHosts`，输出 `?eo-image=1&w=&q=`；`#live` 实况照片必须原样跳过（改 URL 会破坏内嵌视频提取），`siteConfig.edgeone.imageOptimize.enabled` 是总开关；未部署边缘函数/换 CDN 未登记主机时自动回退原图。边缘函数源码/deploy 脚本与缓存/放大/费用约束见本节

## 实况照片视频 Blob 全局缓存

实况照片（JPEG + 尾部内嵌 MP4）的视频提取结果在 app 侧走**一份全局缓存**，而不是每个 `<LivePhoto>` 各提各的。2026-09 灯箱切图卡顿整治时定下。

**为什么**：文章页的 `LivePhoto` 早就把视频提好了，点开灯箱却起一份新实例重提同一份字节（fetch 整张图 + 扫 ftyp 切片 + 建 Blob）；灯箱内切上一张/下一张同理。同一 src 复用一份结果即可。

**设计（`app/composables/useLivePhoto.ts`）**
- 模块级 `videoUrlCache: Map<原图URL, blobUrl | null>`（`null` = 已确认无内嵌 MP4，记一笔避免反复重提）+ `imageUrlCache: Map<url, blobUrl>`（静态图段）+ `inflight: Map<url, Promise>` 做并发去重（同 src 只 fetch 一次）
- `extractLivePhotoMedia(url)` 返回 `{ videoUrl, imageUrl }`。`imageUrl` = MP4 起点之前那段 JPEG 的 blob（同样是 `blob.slice` 惰性视图），**现在有真实读取方**（见下），别再当死代码删；切法见下面那条（EOI 必须紧贴 MP4 起点）
- `peekLivePhotoImageUrl(url)` 是**同步、非响应式**的一次缓存读，专门给「换源那一刻」取值：取到就用本地 blob，取不到退回原 URL。别改成响应式/AWAIT——文章页里图片与提取是并发的，硬等 blob 只会让首屏更慢；而且值必须在 src 赋值时就定下来，晚一步浏览器已经发起请求了
- **`LivePhoto` 的 `<img>` 用 `stillSrc`（= peek ?? cleanSrc）**：灯箱里下一张通常已被预热提取，于是图和视频同出一份字节、一起就位——修掉「视频已就绪、图还在下载」的错帧（实况视频首帧比照片早约 1.5s，露出来就是一张明显不对的图），同时省掉图片那次请求。灯箱预热走 `extractLivePhotoMedia`，故 peek 能命中
- **代际号（cacheEpoch）**：清理时自增。清理前启动的提取跑完时若代际已变，就把刚建的 blob 就地 revoke 并丢弃结果，不再写回 Map（否则刚 revoke 的 blob 又被塞回缓存，下次路由切换前谁也释放不掉）；`finally` 里也只在代际未变时删 `inflight`，避免误删清理后新登记的条目（会导致同一 URL 重复 fetch）
- **静态图的切法**：`bytes[start-2]===0xFF && bytes[start-1]===0xD9`（EOI 紧贴 MP4 起点）。别放宽成扫描窗口——实测线上全部样本都是「间隔 0」，而放宽后一旦把 JPEG 数据里凑出来的 ftyp 当真，就会切出半张图并缓存进 Map 供所有消费者使用（灯箱、`peek`、跟手预览），且 live 分支的 `<img>` 没有 @error，破图会一直挂着
- `start === -1`（标了 #live 却没内嵌 MP4）**不要**再把整包做成 blob：最坏几十 MB，收益只是把 HTTP 缓存命中换成内存命中，直接 `imageUrl: null` 即可
- 清理触发用 **`route.path` 而不是 `fullPath`**：fullPath 含 hash，文章页点目录锚点就会清空整份缓存，而页面上的 LivePhoto 不会重新提取（提取只依赖 shouldLoad/cleanSrc），那篇的实况视频从此播不了
- **播放路径要验身份**：换图时故意不清 `videoBlobUrl`（避免黑帧），所以新 blob 未到的窗口里 `<video>` 挂的还是上一张的 src。`handleMouseEnter`/`handlePlayClick` 的每个 await 之后都要重认一次（`el.src === videoBlobUrl`），否则会播到上一张，或把 stopPlayback 刚恢复的静态图又藏回去（isPlaying 卡在 true、按钮显示暂停、点一次没反应）
- **不接受 AbortSignal**：同 src 的请求是共享的，一个调用方 abort 会连带掐掉别人；且缓存语义与取消冲突。调用方 await 后按自己的状态判断结果还要不要，请求让它跑完入缓存
- **缓存独占所有权**：组件只引用、**永不 revoke**（可能有别的实例指着同一个 URL）。`clearLivePhotoMediaCache()` 在**路由切换**时统一释放（视频段与静态图段一起清）——挂在 `Lightbox.vue` 里（它是 app.vue 挂载一次的全局单例，天然的应用级钩子）。别改成「关灯箱时清」：文章页的 LivePhoto 还在用那些 URL

**Lightbox 侧配合（`app/components/Lightbox.vue`）**
- `.lb-media` 与 `<LivePhoto>` **不挂 `:key`**，让 Vue 按位置/类型复用实例——切图省掉 setup 重跑、refs 重置、IntersectionObserver 重绑。`<img v-else>` 保留 `:key`（与 LivePhoto 是不同 v-if 分支，需靠 key 区分）
- `LivePhoto` 的 watch 里**先提取、后赋值**，不清空 `videoBlobUrl` 再赋新值——`<video>` 的 `v-if` 全程为真、只换 `src` 属性，避免「先卸载（黑帧）→ 再挂载」的闪烁

**首次切换卡顿（2026-09-10 修）**：症状是「第一次切到某张卡、循环回来就顺」——卡的是缓存未命中时的整包提取，不是 `<video>` 解码（解码每次切都重来，循环回来照样要解）。两处：

- **拷贝次数**（主因）：原 `res.arrayBuffer()` → `bytes.slice(start)` → `new Blob([...])` 是**三次整段拷贝**，实况照上传上限 50MB，主线程得扛上百 MB memcpy。现改 `res.blob()`（浏览器托管）→ 仅为扫 ftyp 做一次 `blob.arrayBuffer()` → `createObjectURL(blob.slice(start, blob.size, "video/mp4"))`（**Blob.slice 是惰性视图、零拷贝**），只剩一次。
- **扫 ftyp**：逐字节循环扫几十 MB 太慢，改 `bytes.indexOf(0x66, 4)` 粗筛 `'f'` 再校验后三字节 + 前置 box size ≥ 8。与原循环语义等价——越界位置读出来是 `undefined`，比较自然不成立，不必额外判界。
- **预热**：灯箱里原有的 `<img class="lb-preload">`（`preload` computed）只预热了 HTTP 缓存，视频段仍要等切过去才提。现 `Lightbox.vue` watch 这个 `preload`，对相邻的 `isLive` 张调 `extractLivePhotoMedia(s.cleanSrc)`——key 必须用 `slide.cleanSrc`（去掉 `#live`），与 LivePhoto 内部 `cleanLivePhotoUrl(props.src)` 对齐。放 `requestIdleCallback(warm, {timeout: 1000})`（回退 `setTimeout 200`）里跑，不跟开合 morph / 交叉淡化抢主线程；`immediate: true` 在 SSR 也会触发，故首行 `if (!import.meta.client) return` 必须留着。

**仍在但已无用**：`AbortController`/`extractAbortController` 在这一版被整个删掉了；`extractMotionVideo`（全仓无人调用）也删了。

相关：`domains/media.md` 的「LivePhoto Firefox HEVC 降级」 `domains/media.md` 的「图片灯箱 = 自研 top-layer dialog」 `domains/media.md` 的「小程序实况照片点击播放」

## LivePhoto Firefox HEVC 降级

实测扫描(.attachments + .live-photos 共 16 张)结论:

- **普遍情况(主因)**:线上 .attachments 的实况照片大多是 **single ftyp + HEVC(hvc1)**,Firefox 默认不解 → metadata error。这才是 Firefox 报错的主体。切片逻辑对 single ftyp 无问题。多为微信导出(mmexport*)等只保留主视频段的来源。
- **特例(双 MP4)**:仅原始未压缩的一加照片 `.live-photos/微信图片_20260617205300_8_4.jpg`(9.1MB,OnePlus Ace 5 Ultra 直拍)有 **2 个 ftyp**——安卓 Motion Photo 规范:JPEG 嵌预览(MotionPhotoPreview)+ 主(MotionPhoto)两段 MP4,中间夹 185KB 设备元数据(含机型串),尾部有 JSON 索引 `[{"length":..}]`。findMotionVideoStart 找第一个 ftyp 切到文件尾会产出"预览+元数据+主+JSON"非法 blob。
- **compress 后**:同名文件在 .attachments 为 0.5MB **single + AVC/H.264**(compress-livephoto.ts 产物),Firefox 能播。但用户多数照片没过 H.264 转码,仍是 HEVC。

**修复(前端降级,已生效):** LivePhoto.vue `onVideoError` 监听 video `@error`,失败清 videoBlobUrl/移除 DOM 退化为静态图。@error 不挑根因,HEVC 或切片错都兜底。用户 2026-07-23 确认接受 Firefox 全部降级、不要转码。

> 2026-09-10 起灯箱已换自研 `<Lightbox>`,灯箱内直接渲染 `LivePhoto.vue`,原先 `useFancyboxLivePhoto.ts` 那份重复的 `handleVideoError` 已随 Fancybox 一并删除——降级逻辑现在**只有 LivePhoto.vue 一处**,见 `domains/media.md` 的「图片灯箱 = 自研 top-layer dialog」。

**2026-07-23 Firefox 152 实测确认降级生效**(playwright-firefox):navigate 后 `document.querySelectorAll('video')=0`(video 全移除),console 仅 warning(`NS_ERROR_DOM_MEDIA_NOT_SUPPORTED_ERR (0x806e0003) ... Utility MF Media Engine CDM only support for media engine playback` + `[LivePhoto] 视频解码失败，已退化为静态图` @ LivePhoto.vue:316),**0 error**——降级 graceful,静态图正常。对照同站 Edge 150 下该页 video `readyState=4`、duration 正常、play() 成功。

**How to apply:** Firefox 全部退化已生效。若将来要 Firefox/Chrome 都能播:① 批量 HEVC→H.264(compress-livephoto.ts 接入上传);② ⚠️ compress 脚本也用 findMp4Start 找第一个 ftyp,对**双 MP4 原始文件会切错**(只转出 preview 段),对单 MP4 文件无此问题;③ compress 脚本的 sharp 必须先 `.rotate()` 再 .jpeg():sharp 默认剥离 EXIF,竖拍(Orientation=6)照片会横过来而视频段被 ffmpeg autorotate 转正,两段方向不一致。相关:`domains/media.md` 的「小程序实况照片点击播放」 `domains/media.md` 的「媒体直链 http 被 CSP 拦(Firefox)」

## 小程序实况照片点击播放

mini/ 小程序端实况照片(正文 + 封面)实现为「点击播放」:静态图 <image> + 「实况」badge + ▶按钮,点击后拉整包二进制、扫 `ftyp` 切出内嵌 MP4、<video> 覆盖播放,播完回静态图。

**为何点击而非悬浮**:微信 <video> 是原生组件层级最高,做不了 web 那种图片上悬浮交叉淡入,故退化为点击覆盖播放。这是产品决策,不是没做完。

**关键文件**:
- `src/utils/live-photo.ts` — isLivePhoto/cleanLivePhotoUrl(`#live` 锚点判定/清理)、extractLivePhotoMedia(平台分流)、releaseLivePhotoVideo
- `src/components/live-photo/live-photo.vue` — 组件,props: src/alt/mode/fill(fill=true 封面占满父容器,false 正文 widthFix)/radius(圆角);emit load({width,height}) 供瀑布流分列
- `src/utils/markdown.ts` normalizeImage / `::: live-photo` 分支 — **保留 `#live` 并置 ImageBlock.isLive**(以前是剥掉标记当普通图);markdown-nodes.vue image + md-swiper 分支按 isLive/isLivePhoto 分流
- `src/pages/content/detail.vue` — 4 处封面(photo-hero swiper/单图 + header swiper/单图)按 isLivePhoto(url) 分流
- `src/components/waterfall-grid/waterfall-grid.vue` — 瀑布流实况图用 live-photo,@load 拿宽高比分列;外层 onCellTap 对实况 return(交组件自播,普通图才 previewImage)

**覆盖范围**:正文单图 + `::: live-photo` + 轮播图(swiper) + 瀑布流(waterfall) + 详情页封面,全部支持。

**平台约束/踩过的坑**:
1. 视频段生成:H5 用 Blob+createObjectURL;小程序用 getFileSystemManager().writeFile 写 USER_DATA_PATH 临时文件给 <video>(不能播 blob)。用 `let IS_H5` + 条件编译置真 + 运行时 if/else 分流,**不要**用双 return(vue-tsc 检查原始源码会报 no-unreachable)。
2. uni `<image>` 的 `@load` 事件:Vue 类型标成 DOM `Event`,handler 签名必须 `(e: Event)` 再 `as unknown as {detail}` 取宽高,否则 type-check 报 TS2345。
3. 图片/CDN 域名须加进小程序后台 request 合法域名白名单,否则 uni.request 取不到二进制。
4. 封面 url 的 `#live` 由 `server/api/attachments/upload.post.ts` 上传时注入（`fileUrl = \`${fileUrl}#live\``，约 :221）；mini 的 `server/api/mini/content/[id].get.ts` 经 `toAbsoluteUrl`（`new URL(url).href` 保留锚点）转绝对地址。
5. **原生 <video> 两个通病**(都因原生组件不由 WebView 渲染、层级最高、不受父级裁剪):
   - 点击后首帧解码前显示黑底 → 用 `poster=静态图` 消除黑屏闪烁。
   - 父级 `overflow:hidden`/`border-radius` 裁不了 video → 圆角必须直接加到 video 自身(radius prop)。
6. **交互**:点图片=previewImage 放大;点右下角 ▶按钮(`@tap.stop`)=播放。按钮不能加 pointer-events:none(否则点不动)。
7. **mp-weixin 两个真机崩点(仅小程序端暴露,H5/type-check 不报)**:
   - 组件自定义事件**不能用引用循环变量的内联箭头**绑定,如 `@load="(p)=>onLiveLoad(cell.index,p)"` 编译后 handler 变成字符串 "false",报 `does not have a method "false" to handle event`。解法:给组件加透传 `tag` prop,emit 时带回,父层 `@load="onLiveLoad"` 直接绑函数。
   - setup 同步执行 `cleanLivePhotoUrl(props.src)`,若 props.src 未就绪为 undefined 会 `Cannot read property 'replace' of undefined`。工具函数入参要 `string|undefined|null` 空值保护,组件内 imageSrc 用 computed 而非 setup 期 ref 定值。
8. **微信组件 wxss 选择器禁用**(控制台 warning,清理旧告警时踩到):组件 `.vue <style scoped>` 里**不能用含通配的后代选择器**(如 `.md-callout__body :first-child` 会编成 `* :first-child`)和**属性选择器**(如 `&[disabled]`)。解法:改用 BEM 修饰类(`&--disabled` + `:class` 绑定驱动)替代属性选;竖向间距靠父级 padding + 子块自身 margin,别用 `:first/last-child` 后代重置。另 `uni.getSystemInfoSync()` 已弃用 → 用 `uni.getWindowInfo()`。

验证:mini/ 下 `bun run type-check` + `bunx eslint` + `bun run build:mp-weixin` 均通过。

## 页脚音乐架构 useAudioPlayer

页脚音乐架构(2026-07-23 Edge 实测确认):
- **FooterMusic.vue 不渲染 APlayer**。UI 是自定义 `<button v-if="isLoaded && currentSong">`(歌名 + 封面 `spin-slow` img + 进度条),逻辑全在 `app/composables/useAudioPlayer.ts`。
- **useAudioPlayer 用原生 `new Audio(song.url)`**,audio 是模块级单例且 **detached(不 appendChild 进 DOM)** → `document.querySelectorAll('audio')` 永远 0 是**正常的**,别误判成没初始化的 bug。
- **两套 FooterMusic 实例**响应式互斥:一个包在 `md:hidden`(移动端悬浮 `fixed bottom-8 right-8 z-9999`),一个包在 `max-md:hidden`(桌面端)。桌面视口下移动版 `display:none`、反之亦然;DOM 里同时有两个 button,共享同一 useAudioPlayer 单例(模块级 `isInitialized` 守卫保证 initPlayer 只跑一次)。
- 歌单走 `/api/meting?type=playlist&server&id`,每首 url/pic 是相对代理 `/api/meting?type=url|pic&id`,后端 `server/api/meting.ts` 302 重定向并 toHttps 升级(见 `domains/media.md` 的「媒体直链 http 被 CSP 拦(Firefox)」)。实测 type=url→`https://m702.music.126.net/...mp3`、type=pic→`https://p3.music.126.net/...jpg`;Edge 下 https mp3 加载 `readyState=4`、`duration=30s` 正常。
- **失败计数是会话内存计数,不写 localStorage,且歌单失败与播放失败是两个互相隔离的计数**(**2026-09-14 订正**:早先记的「`meting_api_failure_count` 存 localStorage、两者共用同一计数」已不成立——`useAudioPlayer.ts:22` 明写「不写 localStorage——瞬时失败不再永久弃用播放器,刷新页面自动重试(自动复位)」)。现状:歌单拉取失败用 `METING_MAX_FAILURE_COUNT = 3`,播放失败(error/stalled)`playbackFailureCount` 用 `PLAYBACK_MAX_FAILURE_COUNT = 5`,各自达阈值即停用。

**干扰项**:DOM 里若见到 `.aplayer-container`(list 显示 "A Bar Song (Tipsy)" 之类)那是首页/别处的独立 APlayer,与 FooterMusic 无关,排查页脚音乐时别跟它混。

## app/lib/aplayer 重构版三坑

`app/lib/aplayer/`（被重构过的 APlayer，由 `MetingPlayer.vue` 动态 import，客户端专用）有三个非显而易见、lint/typecheck 抓不到的坑，2026-08-25 audit 后修复：

1. **模板 `.art`→`.ts` 丢失 HTML 转义 → DOM XSS**：原 `{{ }}` art-template 默认转义，改手写模板字符串后 `cover`/`options.theme`/`item.name`/`item.artist`/歌词行直接插值，值来自 `/api/meting` 外部不可信 → 含 `"` 可逃逸 `src="` 注 `onerror=`。修复=`app/lib/aplayer/utils.ts` 加 `escapeHtml` 助手，模板对**文本/属性**插值转义；`icons.*`（内联 SVG，原 `{{@ }}` raw）**不转义**。改模板务必记着。
2. **异步歌词 XHR 竞态：切走再回来永久 "Loading"**：旧 `lrc.switch()` 先写 `parsed[index]='Loading'` 占位，XHR 完成只 `index===list.index` 才写真值 → 切走时真值丢弃且占位 truthy 堵死缓存，切回永不重拉。修复=占位**不入缓存**、真实结果**始终写 parsed**、仅当前曲才刷 DOM，加 `loading[]` 防重复请求 + `destroy()` 中止 `pendingXhr`（`player.destroy()` 已调用）。
3. **拖拽被打断卡死**：进度/音量条 `dragStart` 只把 document 监听与 `disableTimeupdate=false` 放 `thumbUp`(mouseup/touchend)；鼠标拖出窗口释放(Firefox 无 mouseup)/`touchcancel` → 监听驻留 + `disableTimeupdate` 恒 true → 进度/时间/歌词停刷。修复=`pointercancel`+`window blur` 兜底 cancel 清理；移动端给 `.aplayer-bar-wrap`/`.aplayer-volume-bar-wrap` 加 `touch-action:none`。

**相关**：`eventClientX/Y` 勿用 `||`（clientX 合法值 0 会误判进 `changedTouches`）；`bar.set` 需 `Number.isFinite` 钳防 `NaN%`；`Storage.volume` 用 `??` 勿 `||`（0 被当 falsy）；`instances.splice(indexOf(this),1)` 需判 `!= -1`；`add()` 空批早退防 `listCurs[-1]!`。约定4（类型独立 `~/types/aplayer`）已覆盖各模板/构造参数。参见 [[admin-write-catch-swallow-pattern]] `domains/nuxt.md` 的「Nuxt SSR/API 双 bundle 单例坑」。

## QQ音乐听歌数据拿不到

用户计划做"个人动态页"(运动/音乐/视频/消费),其中音乐用 QQ音乐。调研结论(2026-07-25):**QQ音乐"我的听歌排行/播放历史/听歌时长"无法通过合规或稳定途径获取**。

**三条证据:**
1. 官方开放平台 `developer.y.qq.com` 只开播放能力/曲库资源(TME Connect/SDK/车机),无个人听歌接口;年度报告页 `y.qq.com/m/year_personal_xxxx` 明确写"涉及个人听歌数据,仅限客户端查看"。对比网易云 OpenAPI 有 `获取听歌排行` 接口,QQ刻意没开。
2. 主流逆向项目 `jsososo/QQMusicApi`(读 routes/user.js + recommend.js 全源码)带 cookie 后只能拿:`/user/songlist`(我创建的歌单含"我喜欢")、`/user/collect/*`(收藏歌单/专辑)、`/user/follow/*`、`/fans`、`/recommend/daily`(日推=推荐非历史);**无"我的听歌排行/最近播放"接口**,issue #167 Closed 未实现。Rain120 koa2 版同理。
3. 听歌排行走 App 专属鉴权(非 Web c.y.qq.com/u.y.qq.com 批次),Web 逆向够不到。

**理论"重武器":** App 抓包(CAH+Frida 绕 SSL pinning+破 sign),工程量周计、cookie 频过期、随版本失效、合规风险——只宜自玩,不可上对外站点。

**可落地方案(按推荐序):**
- `/user/songlist` 逆向+个人cookie:展示"我的歌单/我喜欢"(非听歌排行,是收藏);接受 cookie 过期维护成本。
- Last.fm scrobble 中转:官方API拉最近播放/排行,但 QQ音乐客户端无原生 scrobble,要桌面端挂插件。
- 手动录录入 admin 后台:最稳。

## 图片灯箱 = 自研 top-layer dialog

`@fancyapps/ui@6` 是**商业许可**（npm license 字段 `SEE LICENSE IN LICENSE.md`），故整体自研；宽松许可的库都没有旋转/翻转（PhotoSwipe 5 是 MIT 但无 rotate/flip）。

### 架构（改灯箱代码前先读）

- `app/components/Lightbox.vue`（全局单例，`app.vue` 里挨着 `<Toaster>` 挂一次）+ `app/composables/useLightbox.ts`（状态）+ `app/types/composables/lightbox.d.ts` + `app/assets/css/lightbox.css`。范式照抄 `useConfirm`/`ConfirmDialog`：Nuxt **`useState`** 承载共享状态，模块级 `let` 只放 DOM 引用。
- **渲染进原生 `<dialog>` + `showModal()`** → 进浏览器 top layer，**天然盖住 z-9999 的页脚悬浮按钮**，并白拿 ESC（`cancel` 事件）、焦点陷阱、背景 inert ⇒ 完全绕开仓库那套 z-index 分层（Dialog/Sheet 是 z-200/201）。`::backdrop` 故意留透明，模糊+底色交给内部 `.lb-backdrop`。
- **触发契约 `data-lightbox="gallery"`**。改名必须**四处一致**：渲染器（`server/utils/markdown.ts`、`useMarkdownWidgets`）、净化白名单（`shared/html.ts` 的 `ADD_ATTR`）、客户端（`useMarkdownImages`）、解析器（`useLightbox` 的 `closest/getAttribute/querySelector`）——**漏掉白名单会被 sanitize 剥掉**。
- 页面侧只调 `register(container)` / `unregister(container)`，**不 bind**；点击走 document 委派、点击时才查 `[data-lightbox]` ⇒ Markdown 事后注入 DOM 的图片照样生效。`findScope` 取**最深**的已注册容器（封面轮播自己也注册），不随 onMounted 次序漂移。
- **开合变形层在原图端取触发元素的可见盒子 + 沿用其 object-fit**（`--lb-morph-fit`），起止帧才与原图逐像素一致：按原图完整内容矩形走，cover 的封面会比看得见的那块大一圈、收尾时图片突然缩回裁切尺寸。盒子矩形用单一 `lb-morph` keyframes 在 `--lb-morph-*0/*1` 两端之间**插值 left/top/width/height**，不用 transform 均匀缩放——两端宽高比不同（留言/友链的 898×150 宽扁封面 vs 灯箱整图）时缩放只能对上一条边。尺寸未知（懒加载未解码、`intrinsicKnown` 为假）时跳过变形直接显示——16:9 占位比例对不上原图。变形层起点沿用触发图的 computed `filter`（暗色主题下 main.css 把全站 `img` 压到 `brightness(0.75)`，而灯箱内 `img` 是 `filter: none`），否则开图瞬间先亮一下、关图末帧再暗一下。`LivePhoto` 通过 `loaded` 事件回传固有尺寸（它的 `<img>` 不在灯箱模板里，挂不到 `@load`）。
- 实况照片：灯箱里**直接渲染 `LivePhoto.vue`**（`:hover-play="false"`）。滑片识别靠 LivePhoto 注入的 `data-live-photo` 标记——**别想从 `<img src>` 反推**（live 分支的 img 渲染的是剥掉 `#live` 的干净地址）。

### 切图动画

- `LightboxTransition`（`app/types/composables/lightbox.d.ts`）存出场层参数；位移走 `.lb-root` 上的 CSS 变量（`--lb-slide-from` / `--lb-out-from` / `--lb-out-to`、`--lb-switch-ms`），插值走 keyframes。入场层 `.lb-slide-track` 与出场层 `.lb-outgoing` 的位移**恒差一个屏宽**，中途才不露底色；拖拽松手时 `switchFromX`/`switchDir` 交接给动画当起点。
- **说明文字要跟图一起动** ⇒ 多包一层 `.lb-caption-track` 承载行内位移。`.lb-caption` 自带 `animation-fill-mode: both` 的淡入，**动画优先级高于行内样式** → 行内 opacity 会被永久压住。同理 **track 上的拖动位移只能用 `translate` 属性、不能用 `transform`**（切图动画动的就是 transform，fill-mode: both 播完还压着行内值 ⇒ 「切图后 300ms 内再拖动」说明文字纹丝不动）。`translate` 与 `transform` 是并列属性，互不覆盖。
- 关闭序列开头要 `endTransition()`：切完 300ms 内就关闭时，否则出场层以全不透明度继续滑，且 `is-sliding`/`is-alt` 的特异性会盖掉关闭淡出、说明文字闪一下。
- `lastRendered.aspect` 要在 `onMediaLoaded` 里回填（切到某张时图还没加载，`intrinsicOverride` 刚被清、尺寸缓存可能也没有，否则记成 16:9 兜底 → 下次切走时出场层按错误比例铺开，肉眼可见地跳）。
- **切图判定键必须是「索引 + 地址」**（`switchKey`）：只认 `cleanSrc` 时，同一张图在画廊里出现两次（正文重复引用很常见）换过去地址不变 → 整段处理被跳过，画面纹丝不动而计数/缩略图选中态都变了。
- **连点切图动画不重播**：类名没变时浏览器不重放 → 看着像瞬移。故 `switchAlt` 每次过渡翻转，`is-alt` 选中同内容的另一份 keyframes，只覆盖 `animation-name`（靠多一个类名把特异性顶上去）。
- 该 watcher 用 `flush: 'post'`：过渡要按**换图后**的舞台尺寸与缩略图条位置算（说明文字在流内、会撑矮舞台），pre 阶段量到的是旧布局。
- 实况照片播到一半切图会整块透明：灯箱按位置复用同一个 LivePhoto 实例（只换 src）⇒ LivePhoto 内部 `watch(cleanSrc)` 必须停播并退回静态图，否则 `isPlaying` 仍为真、图片层停在 `opacity:0` 而下层 `<video>` 已换源不再出帧；卸载时的停播挂 `beforeUnmount`。

### 三个易再犯的坑

1. `goTo` 给 state 赋的是**新对象** ⇒ `watch(state)` 在**切图时也会触发**。用一个 watcher + `opened` 标志区分「开 / 关 / 同画廊切图」：切图只同步内容，不重放开场动画（否则每切一张白屏 350ms）。
2. **关闭序列读不到值**：`close()` 先把 state 置 null ⇒ `index`/`current`/`intrinsic`/`visual` 立刻归零（比例退化 16:9）、计数跳成 `m/0`。故渲染与几何**一律读冻结快照 `display`**（打开时写入、关闭动画播完才清），`state` 只用于判断开合跳变。
3. **动画用 CSS `animation`，不要 `transition` + 双 rAF 编排**：元素本帧新建时 animation 插入即播；transition 得先落一帧初始状态，要 `rAF(rAF(…))` 手工编排——而这段编排在**关闭路径里实测根本不执行**（dataset 探针证实回调一次都没进），开合会冻在起始帧。开合（`lb-morph` keyframes 插值盒子矩形）、切图交叉淡化、进出场淡入淡出**全走 animation**。

### 测动画的两个环境陷阱（判「动画没跑」前先看这里）

- playwright 那台：合成器不产帧 → `transform`/`opacity` 这类**合成器线程**属性的 `currentTime` 恒为 0（用 `el.getAnimations()[0].currentTime` 判定），而主线程属性（如 `background-color`）照常过渡 ⇒ 现象自相矛盾。
- chrome-devtools 那台：宿主 OS 开了「减少动态效果」→ CSS 媒体查询把动画关掉；**JS patch `matchMedia` 影响不到 CSS 媒体查询**，要注入 `!important` 覆盖才能观测。

### 其它要点

- 全局 `img { @apply dark:brightness-75 }`（main.css）会压暗照片，靠 `html .lb-dialog img { filter: none }` 提特异性盖掉。
- 滚动锁定用 `html.with-lightbox` + JS 实测滚动条宽度写 `--lb-scrollbar-width`。
- 触发元素多是 `<img>`（不可聚焦），打开时补 `tabindex="-1"` 才能关闭后把焦点还回去。
- 灯箱图标点击后才渲染、SSR 覆盖不到，已列进 nuxt.config 的 `icon.clientBundle.icons`，否则首次打开逐个回退 `/api/_nuxt_icon` 会闪。
- 行为统一：`links`/`messages` 原先的精简模板 + `trapFocus/placeFocusBack: false` 已废弃，现在都是完整灯箱（工具栏、焦点陷阱与归还）；`agreement.vue` 原先从未注册容器（正文图片点不开），现已补 `register`。

### 两个 Vue/浏览器陷阱

- **模板 ref 在 `onUnmounted` 里已经是 `null`**：`runtime-core` 的 `unmount()` 中 `setRef(ref, null, …, true)` 跑在 `unmountComponent()` **之前** ⇒ `onUnmounted(() => unregister(lightboxContainer.value))` 传的是 null、注销成空操作 → 模块级 `containers` Set 永不收缩（每次离开注册页留下一整棵已分离 DOM），且「容器没了就关灯箱」的保险失效（开着灯箱按后退，灯箱留在新页且仍是 modal，新页完全点不动）。**正确写法：挂载时 `let el = ref.value` 留存元素本身，卸载时传 `el`**；`findScope` 另加 `!isConnected` 兜底剔除。
- **`dialog.close()` 之后再 `focus()` 里面元素是静默失败**（dialog 已 `display:none`）。焦点归还跑在 `close` 事件里，此时若先试「聚焦当前缩略图」并在 `isConnected` 为真时直接 `return`，会跳过兜底、焦点掉到 `body`。必须**确认 `document.activeElement === 目标` 再 return**，否则退到原图（并给它补 `tabindex="-1"`）。
- 指针捕获会把 `click` 重定向到捕获元素（舞台），**点图也会**：关闭判定只能看「按下时目标是否舞台」（`pressedOnBackdrop`），不能看 click 的 `e.target`，否则单击图片就关灯箱、双击缩放永远触发不到；拖拽后的 click 另用「本手势是否移动过」区分（6px 容差），且该标记必须在**命中交互控件提前 return 之前**清；实况照片内部 `img` 缺 `-webkit-user-drag:none` 会被浏览器原生拖图抢走手势、`pointermove` 直接停发（`@dragstart.prevent` 兜 Firefox）。

相关：`domains/media.md` 的「LivePhoto Firefox HEVC 降级」、`domains/media.md` 的「实况照片视频 Blob 全局缓存」、`domains/cache.md` 的「页面缓存三层结构与 EdgeOne 边缘失效（现状）」

## 媒体直链 http 被 CSP 拦(Firefox)

buildCsp()（server/utils/csp.ts）的 media-src/img-src 故意只放 https（注释:去掉 http: 避免混合内容）。但网易云等音乐 CDN 经 `/api/meting?type=url|pic` 走 sendRedirect 返回的直链常是 `http://m701.music.126.net/...`。

**关键差异**:Chrome 对 http 媒体静默升级放行,Firefox 不升级、严格按 CSP media-src 拦截 → 一连串"歌曲加载失败" → useAudioPlayer 连续失败 3 次 → disablePlayer 停用整个页脚音乐（用户报的就是这个,2026-07-23）。

**修复**:server/api/meting.ts 加 `toHttps(url)`,url/pic 两个 case 的 sendRedirect 目标统一 http→https（126.net 等节点同时支持 https）。Chrome 下 no-op,Firefox 下放行。

**How to apply**:后续任何第三方媒体/图片直链走后端代理重定向的,都要 toHttps;遇"Firefox 媒体加载失败 + Chrome 正常"先查 CSP media-src 是否漏了源/是否 http 被拦。个别歌曲 url 返回空（版权/VIP）会被 validateRedirectUrl 拦成 400,属源头问题非 bug,代码已切下一首。相关:[[public-api-explicit-field-whitelist]]

## CDN 图片按需处理（EdgeOne 边缘函数）

`shared/image-url.ts` 的 `optimizedImageUrl(src, width, quality)` / `responsiveImageSrcSet(src, widths, quality)` 给本站 CDN 图片拼 `?eo-image=1&w=<宽>&q=<质量 1-100>`（默认 q75，卡片宽度档 400/640/800/960/1280）。`siteConfig.edgeone.imageOptimize` 是开关与参数源：`enabled=false` 或 `site.cdnUrl` 主机不在 `cdnHosts` 时 helper 全部原样返回、`srcset` 返回空串（改配置需重新 build，旧页面边缘缓存需清）。主机白名单让未部署边缘函数的非 EdgeOne 站点自动回退原图，换 CDN 后不会产生无效的 `eo-image` 查询串。

**跳过规则（不要放宽）**：只处理与 `siteConfig.site.cdnUrl` 同源、主机在 `cdnHosts` 中、URL 无查询串和 hash 的 http(s) 静态位图（jpg/jpeg/png/webp）；站外图片、GIF/SVG、相对路径一律原样返回。**`#live` 实况照片必须跳过**——实况照片地址以 `#live` 结尾，`useLivePhoto` 靠 `fetch(src)` 整包扫描内嵌 MP4，改写成处理后的单帧 WebP 会让视频段提取失败。开发态 `publicAsset` 不拼 CDN 前缀（返回 `/imgs/...` 相对路径），helper 自动退回原图，所以本地 dev 看不到缩放效果是预期。

**EdgeOne 侧（`scripts/edgeone/image-optimize.js` + `bun run edgeone:image:deploy`）**
- 边缘函数按 `eo-image=1&w=&q=` 调 `fetch(request, { eo: { image: { format: "webp", quality, width, avoidSizeIncrease: true } } })`；触发规则只匹配 `host=cdn.imqi1.com` 且 `query_string` 存在 `eo-image`，所以原始地址与实况照片请求完全不进入函数（实测原图 `ftyp` 紧贴 EOI、字节与原图一致），未带参数或非 jpg/png/webp 路径函数内也原样 `fetch(request)`。
- 规则/函数通过 TEO API 部署，配置下发约 1-2 分钟；`CreateFunctionRule` 的 `exist` 条件不能带 `Values`（带上会报 `InvalidParameter...ValuesNumber`）；`DescribeFunctions` 返回的 `Name` 带 `-zone-<id>-<appid>` 后缀，按前缀/Remark 认自己的函数。
- 实测缓存键包含查询参数：同一路径不同 `w`/`q` 相互独立、与原始地址独立，处理结果 `EO-Cache-Status` 会 MISS→HIT，响应保留 `Access-Control-Allow-Origin: *`（跨域 `crossorigin="anonymous"` 可用）。
- `avoidSizeIncrease` 只在**输出体积大于原图**时回退原图，不阻止像素放大：宽度小于 `w` 的源图会被放大到目标宽（如 258px 原图请求 w=640 返回 640px WebP）。已知小图别用超大宽度档；社区反馈该参数可能返回空 body，改函数后要用 jpg/png/webp 各实测一次。
- 计费走 EdgeOne「媒体处理次数」：命中边缘缓存的重复请求不再处理；想彻底停用处理改 `siteConfig.edgeone.imageOptimize.enabled=false` 重新 build，或删规则/函数。

**接入点**
- 正文 Markdown 非实况图片由 `server/utils/markdown.ts` 渲染时把 `src` 改成 `optimizedImageUrl(src, markdownWidth=1600)`；实况分支保持 raw `src` 进 `data-params`。
- `LivePhoto.vue` 只优化**非实况**的 `actualSrc`（`livePhotoWidth=1280`）；实况的 `stillSrc`/`cleanSrc` 与灯箱触发 `data-lb-src` 始终用原始地址，灯箱非实况点开仍拿原图。`MarkdownCard.vue` 缩略图用 320。
- 卡片封面模板统一 `:src="optimizedImageUrl(url, 960)"` + `:srcset="responsiveImageSrcSet(url) || undefined"` + `sizes`；小图（头像、二维码）用单档 `optimizedImageUrl` + 更高 quality。`srcset` 返回空串时靠 `|| undefined` 省略属性，别输出空的 `srcset=""`。
