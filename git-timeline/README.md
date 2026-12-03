# git-timeline

Claude Code Mod：在对话右侧的 dock 面板里显示当前仓库的 Git 时间线。

## 功能

- 顶部「检出」下拉列出主检出与各 worktree（来自 `git worktree list`），切换后提交历史、分支、文件与打开路径都指向该检出。
- 「拉取本检出」对选中的检出执行 `git pull`；「全部拉取」串行拉取所有检出，无上游分支自动跳过，结果显示在面板与 toast。
- 显示最近 60 个提交，每行左侧是短哈希与标题，右侧是作者与日期列；每 20 秒与每轮对话后自动刷新（仅面板显示时）。
- 点击提交懒加载 `git show --name-status` 展开变更文件；「树状 / 列表」切换扁平列表与按目录缩进的树，无文件的单链目录自动合并。
- 点击文件通过 `mcp__ccd_view__show_pane` 在客户端自带文件面板打开；删除态文件不可点。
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

## 加载

```bash
claude --plugin-dir /Users/chendongmin/Documents/workplace/claude-mods/git-timeline
```

或在 `~/.claude/settings.json` 的 `env.CLAUDE_CODE_PLUGIN_DIRS` 里配置（见仓库根 README）。
