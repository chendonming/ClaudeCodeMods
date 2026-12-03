# Claude Code Mods

自用的 Claude Code Mod（插件）集合。每个子目录是一个独立插件。

## 包含的 Mod

### git-timeline

对话右侧的 Git 时间线面板：

- 「检出」下拉切换主检出与各 worktree，提交历史、分支、文件随之切换
- 「拉取本检出」「全部拉取」对选中的 / 所有检出执行 `git pull`
- 提交列表每 20 秒与每轮对话后自动刷新（仅面板显示时）
- 点击提交查看变更文件，支持扁平列表与目录树（自动合并单链目录）
- 提交内文件可切换两种打开方式：客户端文件面板查看内容，或在时间线面板内查看该提交的红绿 diff；工作区变更文件点击后在桌面端 Changes 面板查看未提交 diff
- 展示工作区未提交更改（暂存 / 未暂存两组），文件和文件夹可用 +/- 暂存或取消暂存，并可直接填写提交信息提交，或让 AI 生成提交信息并提交
- `/git-timeline` 命令重新打开面板

详见 [`git-timeline/README.md`](git-timeline/README.md)。

## 安装

在终端会话的提示符输入：

```
/plugin install git-timeline --marketplace chendonming/ClaudeCodeMods
```

按提示确认添加 marketplace（`y`），再选择安装作用域（通常为 user）。也可以在 shell 中直接执行：

```bash
claude plugin install git-timeline --marketplace chendonming/ClaudeCodeMods
```

## 开发

```bash
claude plugin validate git-timeline
claude plugin test git-timeline
```

### 本地加载

开发时可以直接从本地目录加载，保存文件后在回合结束时热重载。

单次会话：

```bash
claude --plugin-dir /path/to/claude-mods/git-timeline
```

桌面应用没有命令行参数，从 `~/.claude/settings.json` 的 `env` 读取该变量：

```json
{
  "env": {
    "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/claude-mods/git-timeline"
  }
}
```

多个插件用路径分隔符连接（macOS 为 `:`）。
