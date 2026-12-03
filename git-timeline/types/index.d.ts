export type GitCommit = {
  hash: string
  short: string
  date: string
  author: string
  subject: string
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

/** 点击文件时打开内容面板还是 diff 面板。 */
export type OpenMode = 'content' | 'diff'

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
    }
  }
}
