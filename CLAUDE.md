# CLAUDE.md — Claude Code Mod 集合

本仓库是自用 Claude Code Mod（插件）的集合。每个一级子目录是一个独立插件，遵循 Claude Code 插件结构：

- `.claude-plugin/plugin.json` — 清单（name、version、description；使用 `$.state` 时带 `types`）
- `hooks/hooks.json` — 指向 hooks 模块
- `hooks/register.tsx` — 钩子模块，导出 `register`
- `types/index.d.ts` — `$.state` 契约（仅使用 `$.state` 的 mod）
- `tests/*.test.tsx` — `claude plugin test` 用例

引擎加载 mod 时会在 `.claude-plugin/types/` 与 mod 根生成类型声明和 `tsconfig.json`，这些生成物不入库（见 `.gitignore`）。

## 现有 Mod

| Mod | 说明 |
| --- | --- |
| `git-timeline` | 对话右侧的 Git 时间线面板：检出切换、单检出/全部拉取、提交与变更文件、客户端文件面板打开。详见 `git-timeline/README.md`。 |

## 开发与验证

改完必须通过：

```bash
claude plugin validate <mod>
claude plugin test <mod>
```

类型检查（引擎已加载该 mod、生成 `.claude-plugin/types/` 后）：

```bash
tsc -p <mod>
```

约定：

- 文档、注释、界面文案用中文。
- hooks 模块只从 `'claude-code'` 导入类型；运行环境无 DOM、无 Node、无定时器（用 `$.clock`）。
- `$` 只能传给文件顶层声明的函数（function 或顶层 const），否则 `claude plugin validate` 拒绝。
- `$.state` 的每个键在 `types/index.d.ts` 的 `PluginState` 里用 `Shaped<T>` 声明；atom 的 `shape` tag 变更时同步契约与读取方。
- 不提交密钥或本机专属配置。
