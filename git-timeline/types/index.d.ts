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
      failure: Shaped<string | null>
    }
  }
}
