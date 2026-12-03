export type GitCommit = {
  hash: string
  short: string
  date: string
  author: string
  subject: string
  /** 标题之后的正文，保留原始换行；没有正文时为空串。 */
  body: string
}

export type GitFileChange = {
  status: string
  path: string
}

export type WorktreeInfo = {
  path: string
  label: string
  branch: string
  isMain: boolean
}

/** 点击文件时在客户端打开内容，还是在面板内显示该提交的 diff。 */
export type OpenMode = 'content' | 'diff'

/** diff 模式下点开的“提交 + 文件”。 */
export type CommitFileTarget = {
  hash: string
  short: string
  path: string
}

/** 工作区中的一个变更；同一文件可以同时有暂存与未暂存两条。 */
export type WorkingFile = {
  path: string
  oldPath: string
  status: string
  isStaged: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'git-timeline': {
      commits: Shaped<GitCommit[]>
      branch: Shaped<string>
      root: Shaped<string>
      worktrees: Shaped<WorktreeInfo[]>
      selected: Shaped<string>
      pulling: Shaped<boolean>
      pullNote: Shaped<string | null>
      expanded: Shaped<string | null>
      files: Shaped<GitFileChange[]>
      fileBusy: Shaped<boolean>
      isBusy: Shaped<boolean>
      isTree: Shaped<boolean>
      openMode: Shaped<OpenMode>
      working: Shaped<WorkingFile[]>
      commitMessage: Shaped<string>
      changeBusy: Shaped<boolean>
      aiSubmit: Shaped<boolean>
      failure: Shaped<string | null>
      diffTarget: Shaped<CommitFileTarget | null>
      diffText: Shaped<string>
      diffBusy: Shaped<boolean>
      diffNote: Shaped<string | null>
    }
  }
}
