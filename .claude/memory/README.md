# 项目记忆（.claude/memory）

Claude Code 关于本项目的踩坑/约定记忆，**git 跟踪、随仓库分享**。

## 结构（两层）

- `MEMORY.md` = **每会话自动加载的常驻索引**：13 条「跨任务都可能踩」的约定（各占一个单文件）+ 域索引表 + 维护约定
- `domains/<域>.md` = **按域合并的踩坑**：testing / e2e / nuxt / editor / media / mini / map / security / cache / ops / db / desktop 共 12 个。每个文件顶部有「本域索引」（一条一行 hook），正文每条记忆一节 `## <标题>`
- 常驻那 13 条保持单文件，域文件里用 `[[slug]]` 引用它们；域文件之间用 `` `domains/x.md` 的「标题」 `` 互指

## 怎么用

- 动某域之前先读对应 `domains/<域>.md`：先看顶部索引定位，再读那一节
- 新记忆默认追加进域文件（索引加一行 + 正文加一节）；只有跨任务都踩的才进 `MEMORY.md` 常驻区
- 索引行只写触发条件与结论，细节留正文；已下线 / 已被 lint 或类型强制的直接删，git 可回溯，不另开 archive

## 与自动加载路径的关系

Claude Code 的 auto-memory 只从**用户级目录**加载（`~/.claude/projects/<路径派生ID>/memory/`，ID 由项目路径派生，**随机器/路径不同——勿写死**）。

本机该目录是本仓库 `.claude/memory` 的**目录联接（junction）**：两边是同一份文件，只写仓库这份即可，自动加载的也是它。换机或移动仓库后联接失效，重建：

```powershell
New-Item -ItemType Junction -Path "<用户级 memory 路径>" -Target "<仓库>\.claude\memory"
```

junction 不需要管理员权限；`mklink /J` 在 Git Bash 下会被 MSYS 路径转换吃掉 `/J` 参数，用 PowerShell 建。

## 约定

- 类型：`user` / `feedback` / `project` / `reference`
- 每条一个重点（修 bug 留的坑、团队规范、外部资源指针）
- 别记仓库本身已记录的东西（代码结构、git 历史、CLAUDE.md）
- 别记一次性问题：很多 bug / 怪现象是「以前改的代码或老依赖在新环境下才暴露」的一次性结论，不是多处反复复用的知识，修完即可（详见 `MEMORY.md` 维护约定）
