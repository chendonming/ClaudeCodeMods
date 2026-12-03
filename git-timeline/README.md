# git-timeline

Claude Code Mod：在对话右侧的 dock 面板里显示当前仓库的 Git 时间线。

## 功能

- 顶部「检出」下拉列出主检出与各 worktree（来自 `git worktree list`），切换后提交历史、分支、文件与打开路径都指向该检出。
- 「拉取本检出」对选中的检出执行 `git pull`；「全部拉取」串行拉取所有检出，无上游分支自动跳过，结果显示在面板与 toast。
- 显示最近 60 个提交，每行左侧是短哈希与标题（标题过长时以省略号截断），右侧是作者与日期列；鼠标悬停在提交行上会展开完整标题、正文与完整哈希等提交信息；每 20 秒与每轮对话后自动刷新（仅面板显示时）。
- 点击提交懒加载 `git show --name-status` 展开变更文件；「树状 / 列表」切换扁平列表与按目录缩进的树，无文件的单链目录自动合并。
- 「提交文件：内容 / diff」切换提交内文件的点击行为：内容模式在客户端 Files 面板打开文件；diff 模式在时间线面板内展开该提交中这个文件的 diff，按红绿着色，超过 400 行截断，再次点击收起。删除态文件在 diff 模式下同样可查看。
- 工作区「暂存的更改 / 更改」里的文件行可点击，在桌面端 Changes 面板定位到该文件的未提交 diff。
- 顶部显示当前检出的未提交更改，分为「暂存的更改」与「更改」两组，按目录树展示。
- 每个文件与文件夹行都有「+」（暂存，`git add -A`）或「-」（取消暂存，`git restore --staged`，重命名同时处理旧路径）按钮。
- 提交信息输入框与「提交」按钮支持回车或点击提交；成功后清空输入并刷新时间线与更改列表。
- 「AI 提交」按钮直接运行 `/git-commit` 命令，调用 `git-commit` skill 完成提交；回合结束后按钮恢复。
- `/git-timeline` 命令重新打开面板。

## 结构

- `.claude-plugin/plugin.json` — 清单
- `hooks/hooks.json`、`hooks/register.tsx` — 钩子模块
- `types/index.d.ts` — `$.state` 契约
- `tests/pane.test.tsx` — `claude plugin test` 用例

## 验证

```bash
claude plugin validate .
claude plugin test .
```

## 安装

在终端会话的提示符输入：

```
/plugin install git-timeline --marketplace chendonming/ClaudeCodeMods
```

按提示确认添加 marketplace（`y`），再选择安装作用域（通常为 user）。也可以在 shell 中直接执行：

```bash
claude plugin install git-timeline --marketplace chendonming/ClaudeCodeMods
```

## 本地开发

修改本仓库代码时，用 `--plugin-dir` 从本地目录加载，保存文件后在回合结束时热重载：

```bash
claude --plugin-dir /path/to/claude-mods/git-timeline
```

桌面应用没有命令行参数，在 `~/.claude/settings.json` 的 `env.CLAUDE_CODE_PLUGIN_DIRS` 里配置路径（见仓库根 README）。
