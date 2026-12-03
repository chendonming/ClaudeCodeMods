# Claude Code Mods

自用的 Claude Code Mod（插件）集合。每个子目录是一个独立插件。

## 包含的 Mod

### git-timeline

对话右侧的 Git 时间线面板：

- 「检出」下拉切换主检出与各 worktree，提交历史、分支、文件随之切换
- 「拉取本检出」「全部拉取」对选中的 / 所有检出执行 `git pull`
- 提交列表每 20 秒与每轮对话后自动刷新（仅面板显示时）
- 点击提交查看变更文件，支持扁平列表与目录树（自动合并单链目录）
- 点击文件在 Claude 客户端的文件面板中打开
- `/git-timeline` 命令重新打开面板

详见 [`git-timeline/README.md`](git-timeline/README.md)。

## 加载

单次会话：

```bash
claude --plugin-dir /Users/chendongmin/Documents/workplace/claude-mods/git-timeline
```

所有会话（重启后生效），写入 `~/.claude/settings.json`：

```json
{
  "env": {
    "CLAUDE_CODE_PLUGIN_DIRS": "/Users/chendongmin/Documents/workplace/claude-mods/git-timeline"
  }
}
```

多个插件用路径分隔符连接（macOS 为 `:`）。桌面应用从 settings 的 `env` 读取该变量。

## 开发

```bash
claude plugin validate git-timeline
claude plugin test git-timeline
```

已加载的插件目录在保存文件后于回合结束时热重载。
