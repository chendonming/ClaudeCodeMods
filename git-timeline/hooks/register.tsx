import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type {
  CommitFileTarget,
  GitCommit,
  GitFileChange,
  OpenMode,
  WorkingFile,
  WorktreeInfo,
} from '../types'

const PANE = 'git-timeline'
const FIELD = '\u001f'
const RECORD = '\u001e'
const COMMIT_LIMIT = 60
const REFRESH_MS = 20_000
const GIT_TIMEOUT_MS = 10_000
const PULL_TIMEOUT_MS = 120_000
const MAX_DIFF_LINES = 400

const commits = atom(
  { plugin: 'git-timeline', key: 'commits' } as const,
  [] as GitCommit[],
  { shape: 'commits-2' },
)

const branch = atom(
  { plugin: 'git-timeline', key: 'branch' } as const,
  '',
  { shape: 'branch-1' },
)

const rootDir = atom(
  { plugin: 'git-timeline', key: 'root' } as const,
  '',
  { shape: 'root-1' },
)

const worktrees = atom(
  { plugin: 'git-timeline', key: 'worktrees' } as const,
  [] as WorktreeInfo[],
  { shape: 'worktrees-1' },
)

const selected = atom(
  { plugin: 'git-timeline', key: 'selected' } as const,
  '',
  { shape: 'selected-1' },
)

const pulling = atom(
  { plugin: 'git-timeline', key: 'pulling' } as const,
  false,
  { shape: 'pulling-1' },
)

const pullNote = atom(
  { plugin: 'git-timeline', key: 'pullNote' } as const,
  null as string | null,
  { shape: 'pullNote-1' },
)

const expanded = atom(
  { plugin: 'git-timeline', key: 'expanded' } as const,
  null as string | null,
  { shape: 'expanded-1' },
)

const files = atom(
  { plugin: 'git-timeline', key: 'files' } as const,
  [] as GitFileChange[],
  { shape: 'files-1' },
)

const fileBusy = atom(
  { plugin: 'git-timeline', key: 'fileBusy' } as const,
  false,
  { shape: 'fileBusy-1' },
)

const isBusy = atom(
  { plugin: 'git-timeline', key: 'isBusy' } as const,
  false,
  { shape: 'isBusy-1' },
)

const isTree = atom(
  { plugin: 'git-timeline', key: 'isTree' } as const,
  false,
  { shape: 'isTree-1' },
)

const openMode = atom(
  { plugin: 'git-timeline', key: 'openMode' } as const,
  'content' as OpenMode,
  { shape: 'openMode-1' },
)

const working = atom(
  { plugin: 'git-timeline', key: 'working' } as const,
  [] as WorkingFile[],
  { shape: 'working-1' },
)

const commitMessage = atom(
  { plugin: 'git-timeline', key: 'commitMessage' } as const,
  '',
  { shape: 'commitMessage-1' },
)

const changeBusy = atom(
  { plugin: 'git-timeline', key: 'changeBusy' } as const,
  false,
  { shape: 'changeBusy-1' },
)

const aiSubmit = atom(
  { plugin: 'git-timeline', key: 'aiSubmit' } as const,
  false,
  { shape: 'aiSubmit-1' },
)

const failure = atom(
  { plugin: 'git-timeline', key: 'failure' } as const,
  null as string | null,
  { shape: 'failure-1' },
)

const diffTarget = atom(
  { plugin: 'git-timeline', key: 'diffTarget' } as const,
  null as CommitFileTarget | null,
  { shape: 'diffTarget-1' },
)

const diffText = atom(
  { plugin: 'git-timeline', key: 'diffText' } as const,
  '',
  { shape: 'diffText-1' },
)

const diffBusy = atom(
  { plugin: 'git-timeline', key: 'diffBusy' } as const,
  false,
  { shape: 'diffBusy-1' },
)

const diffNote = atom(
  { plugin: 'git-timeline', key: 'diffNote' } as const,
  null as string | null,
  { shape: 'diffNote-1' },
)

let refreshing = false
let toggleToken = 0
let diffToken = 0

export function parseCommits(stdout: string): GitCommit[] {
  return stdout
    .split(RECORD)
    // 提交之间还有一个换行；正文本身可以跨行。
    .map(chunk => chunk.replace(/^[\r\n]+/, ''))
    .filter(chunk => chunk.length > 0)
    .map(chunk => {
      const parts = chunk.split(FIELD)
      return {
        hash: parts[0] ?? '',
        short: parts[1] ?? '',
        date: parts[2] ?? '',
        author: parts[3] ?? '',
        subject: parts[4] ?? '',
        body: parts
          .slice(5)
          .join(FIELD)
          .replace(/\s+$/, ''),
      }
    })
}

function parseFiles(stdout: string): GitFileChange[] {
  return stdout
    .split('\n')
    .filter(line => line.length > 0)
    .map(line => {
      const parts = line.split('\t')
      return {
        status: (parts[0] ?? '?').charAt(0) || '?',
        path: parts.length >= 3 ? `${parts[1]} → ${parts[2]}` : parts[1] ?? '',
      }
    })
}

export function parseStatus(stdout: string): WorkingFile[] {
  const tokens = stdout.split('\0')
  const list: WorkingFile[] = []
  for (let index = 0; index < tokens.length; index += 1) {
    const entry = tokens[index] ?? ''
    if (entry.length < 4) continue
    const x = entry.charAt(0)
    const y = entry.charAt(1)
    const path = entry.slice(3)
    let oldPath = ''
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      oldPath = tokens[index + 1] ?? ''
      index += 1
    }
    if (x === '?' && y === '?') {
      list.push({ path, oldPath: '', status: 'U', isStaged: false })
      continue
    }
    if (x !== ' ' && x !== '!' && x !== '?') {
      list.push({ path, oldPath, status: x, isStaged: true })
    }
    if (y !== ' ' && y !== '!') {
      list.push({ path, oldPath, status: y, isStaged: false })
    }
  }
  return list
}

function statusColor(status: string): string {
  if (status === 'A' || status === 'U' || status === '?') return 'diffAdded'
  if (status === 'D') return 'diffRemoved'
  if (status === 'M') return 'warning'
  return 'subtle'
}

const DIFF_HEADER_PREFIXES = [
  'diff --git ',
  'index ',
  '--- ',
  '+++ ',
  'new file mode ',
  'deleted file mode ',
  'old mode ',
  'new mode ',
  'similarity index ',
  'dissimilarity index ',
  'rename from ',
  'rename to ',
  'copy from ',
  'copy to ',
  'Binary files ',
  '\\ No newline',
]

function isDiffHeader(line: string): boolean {
  return DIFF_HEADER_PREFIXES.some(prefix => line.startsWith(prefix))
}

function firstLine(text: string): string {
  const line = text.split('\n').find(one => one.trim().length > 0)
  return (line ?? '').trim()
}

function worktreeLabel(path: string, isMain: boolean): string {
  if (isMain) return '主检出'
  const slot = /\/slot(\d+)$/.exec(path)
  if (slot) return `slot${slot[1]}`
  return path.split('/').filter(Boolean).pop() ?? path
}

export function parseWorktrees(porcelain: string): WorktreeInfo[] {
  const found: WorktreeInfo[] = []
  let path = ''
  let branch = ''
  let isBare = false

  const flush = (): void => {
    if (!path || isBare) return
    const isMain = found.length === 0
    found.push({ path, label: worktreeLabel(path, isMain), branch, isMain })
  }

  for (const line of porcelain.split('\n')) {
    if (line.startsWith('worktree ')) {
      flush()
      path = line.slice('worktree '.length).trim()
      branch = ''
      isBare = false
    } else if (line.startsWith('branch ') && path) {
      branch = line.slice('branch '.length).replace('refs/heads/', '').trim()
    } else if (line === 'bare' && path) {
      isBare = true
    }
  }
  flush()
  return found
}

type TreeDir = {
  name: string
  full: string
  dirs: TreeDir[]
  files: TreeLeaf[]
}
type TreeLeaf = { name: string; status: string; path: string }

type TreeRow =
  | { kind: 'dir'; name: string; depth: number; path: string }
  | { kind: 'file'; name: string; depth: number; status: string; path: string }

function treePath(path: string): string {
  const arrow = path.indexOf(' → ')
  return arrow >= 0 ? path.slice(arrow + 3) : path
}

export function buildRows(changes: GitFileChange[]): TreeRow[] {
  const root: TreeDir = { name: '', full: '', dirs: [], files: [] }

  for (const change of changes) {
    const parts = treePath(change.path)
      .split('/')
      .filter(part => part.length > 0)
    const name = parts.pop() ?? change.path
    let dir = root
    for (const part of parts) {
      let next = dir.dirs.find(child => child.name === part)
      if (!next) {
        next = {
          name: part,
          full: dir.full ? `${dir.full}/${part}` : part,
          dirs: [],
          files: [],
        }
        dir.dirs.push(next)
      }
      dir = next
    }
    dir.files.push({ name, status: change.status, path: change.path })
  }

  const sort = (dir: TreeDir): void => {
    dir.dirs.sort((left, right) => left.name.localeCompare(right.name))
    dir.files.sort((left, right) => left.name.localeCompare(right.name))
    dir.dirs.forEach(sort)
  }
  sort(root)

  const rows: TreeRow[] = []
  const walk = (dir: TreeDir, depth: number): void => {
    for (const sub of dir.dirs) {
      let label = sub.name
      let node = sub
      while (node.files.length === 0 && node.dirs.length === 1) {
        const next = node.dirs[0]
        if (!next) break
        node = next
        label = `${label}/${node.name}`
      }
      rows.push({ kind: 'dir', name: label, depth, path: node.full })
      walk(node, depth + 1)
    }
    for (const file of dir.files) {
      rows.push({
        kind: 'file',
        name: file.name,
        depth,
        status: file.status,
        path: file.path,
      })
    }
  }
  walk(root, 0)
  return rows
}

function git(
  $: EngineInterface,
  cwd: string,
  args: readonly string[],
  timeoutMs = GIT_TIMEOUT_MS,
) {
  return $.process.run(['git', '-C', cwd, ...args], { timeoutMs })
}

export function absolutePath(root: string, path: string): string {
  const target = treePath(path)
  return root ? `${root}/${target}` : target
}

async function openInClient($: EngineInterface, path: string) {
  const root = await read($, rootDir)
  const full = absolutePath(root, path)
  try {
    await $.tool.call({
      tool: 'mcp__ccd_view__show_pane',
      pane: 'file',
      path: full,
    })
  } catch (error) {
    $.ui.toast(`无法在客户端打开文件：${String(error)}`)
  }
}

async function openWorkingDiff($: EngineInterface, path: string) {
  const root = await read($, rootDir)
  const full = absolutePath(root, path)
  try {
    // Changes 面板默认就是工作区范围，带 path 即可定位到该文件的未提交 diff。
    await $.tool.call({
      tool: 'mcp__ccd_view__show_pane',
      pane: 'diff',
      path: full,
    })
  } catch (error) {
    $.ui.toast(`无法打开 diff：${String(error)}`)
  }
}

async function closeCommitDiff($: EngineInterface) {
  diffToken += 1
  await update($, diffTarget, () => null)
  await update($, diffText, () => '')
  await update($, diffNote, () => null)
  await update($, diffBusy, () => false)
}

async function openCommitDiff(
  $: EngineInterface,
  commit: GitCommit,
  path: string,
) {
  const current = await read($, diffTarget)
  if (current && current.hash === commit.hash && current.path === path) {
    await closeCommitDiff($)
    return
  }
  diffToken += 1
  const token = diffToken
  await update($, diffTarget, () => ({
    hash: commit.hash,
    short: commit.short,
    path,
  }))
  await update($, diffText, () => '')
  await update($, diffNote, () => null)
  await update($, diffBusy, () => true)
  try {
    const cwd = (await read($, selected)) || (await $.session.cwd())
    const result = await git($, cwd, [
      'show',
      '--format=',
      '--no-color',
      '--first-parent',
      '-U3',
      commit.hash,
      '--',
      treePath(path),
    ])
    if (token !== diffToken) return
    if (result.exitCode !== 0) {
      await update($, diffNote, () =>
        `读取 diff 失败：${firstLine(result.stderr || result.stdout)}`,
      )
      return
    }
    await update($, diffText, () => result.stdout)
    if (result.isStdoutTruncated) {
      await update($, diffNote, () => 'diff 过长，输出已截断')
    }
  } catch (error) {
    if (token === diffToken) await update($, diffNote, () => String(error))
  } finally {
    if (token === diffToken) await update($, diffBusy, () => false)
  }
}

async function labelOf($: EngineInterface, path: string): Promise<string> {
  const list = await read($, worktrees)
  return list.find(one => one.path === path)?.label ?? path
}

async function refresh($: EngineInterface, fallbackCwd?: string) {
  if (refreshing) return
  refreshing = true
  await update($, isBusy, () => true)
  try {
    const sessionCwd = fallbackCwd ?? (await $.session.cwd())
    const listing = await git($, sessionCwd, ['worktree', 'list', '--porcelain'])
    const found = listing.exitCode === 0 ? parseWorktrees(listing.stdout) : []
    const wanted = await read($, selected)
    let dir = wanted || sessionCwd

    if (found.length > 0) {
      if (!found.some(one => one.path === dir)) {
        dir =
          found.find(
            one => sessionCwd === one.path || sessionCwd.startsWith(`${one.path}/`),
          )?.path ??
          found[0]?.path ??
          sessionCwd
      }
      await update($, worktrees, () => found)
      if (dir !== wanted) await update($, selected, () => dir)
    }

    const head = await git($, dir, ['branch', '--show-current'])
    const top = await git($, dir, ['rev-parse', '--show-toplevel'])
    const status = await git($, dir, [
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
    ])
    await update($, working, () =>
      status.exitCode === 0 ? parseStatus(status.stdout) : [],
    )
    const log = await git($, dir, [
      'log',
      '-n',
      String(COMMIT_LIMIT),
      `--pretty=format:%H${FIELD}%h${FIELD}%ad${FIELD}%an${FIELD}%s${FIELD}%b${RECORD}`,
      '--date=format:%m-%d %H:%M',
    ])
    if (log.exitCode !== 0) {
      await update($, commits, () => [])
      await update($, failure, () => '读取 git 历史失败')
      return
    }
    const list = parseCommits(log.stdout)
    await update($, commits, () => list)
    await update($, branch, () => (head.exitCode === 0 ? head.stdout.trim() : ''))
    await update($, rootDir, () => (top.exitCode === 0 ? top.stdout.trim() : ''))
    await update($, failure, () => (list.length === 0 ? '暂无提交' : null))
  } catch (error) {
    await update($, failure, () => String(error))
  } finally {
    refreshing = false
    await update($, isBusy, () => false)
  }
}

async function refreshIfShown($: EngineInterface) {
  const panes = await $.ui.panes()
  const pane = panes.find(one => one.id === PANE)
  if (pane?.isPlaced && pane.isShown) await refresh($)
}

async function switchWorktree($: EngineInterface, path: string) {
  await update($, selected, () => path)
  await update($, expanded, () => null)
  await update($, files, () => [])
  await update($, pullNote, () => null)
  await closeCommitDiff($)
  await refresh($)
}

async function pullOne($: EngineInterface) {
  if (await read($, pulling)) return
  const target = await read($, selected)
  if (!target) return
  const label = await labelOf($, target)
  await update($, pulling, () => true)
  try {
    const result = await git($, target, ['pull'], PULL_TIMEOUT_MS)
    const note =
      result.exitCode === 0
        ? `${label} 已拉取`
        : `${label} 拉取失败：${firstLine(result.stderr || result.stdout)}`
    await update($, pullNote, () => note)
    $.ui.toast(note)
  } catch (error) {
    const note = `${label} 拉取失败：${String(error)}`
    await update($, pullNote, () => note)
    $.ui.toast(note)
  } finally {
    await update($, pulling, () => false)
    await refresh($)
  }
}

async function pullAll($: EngineInterface) {
  if (await read($, pulling)) return
  const list = await read($, worktrees)
  if (list.length === 0) return
  await update($, pulling, () => true)
  try {
    let ok = 0
    let skip = 0
    const failures: string[] = []
    for (const tree of list) {
      const upstream = await git($, tree.path, ['rev-parse', '--abbrev-ref', '@{u}'])
      if (upstream.exitCode !== 0) {
        skip += 1
        continue
      }
      const result = await git($, tree.path, ['pull'], PULL_TIMEOUT_MS)
      if (result.exitCode === 0) ok += 1
      else failures.push(`${tree.label}: ${firstLine(result.stderr || result.stdout)}`)
    }
    const note = `拉取完成：成功 ${ok}、无上游 ${skip}、失败 ${failures.length}${
      failures.length > 0 ? `（${failures[0]}）` : ''
    }`
    await update($, pullNote, () => note)
    $.ui.toast(note)
  } catch (error) {
    const note = `拉取失败：${String(error)}`
    await update($, pullNote, () => note)
    $.ui.toast(note)
  } finally {
    await update($, pulling, () => false)
    await refresh($)
  }
}

async function unstagePath(
  $: EngineInterface,
  cwd: string,
  paths: string[],
) {
  const restored = await git($, cwd, ['restore', '--staged', '--', ...paths])
  if (restored.exitCode === 0) return restored
  // 还没有任何提交时 restore 没有 HEAD，退回到从索引移除。
  return git($, cwd, ['rm', '--cached', '-r', '--', ...paths])
}

async function applyChange(
  $: EngineInterface,
  path: string,
  isStaged: boolean,
  oldPath = '',
) {
  if (await read($, changeBusy)) return
  const cwd = (await read($, selected)) || (await $.session.cwd())
  await update($, changeBusy, () => true)
  try {
    const result = isStaged
      ? await unstagePath(
          $,
          cwd,
          oldPath && oldPath !== path ? [oldPath, path] : [path],
        )
      : await git($, cwd, ['add', '-A', '--', path])
    if (result.exitCode !== 0) {
      $.ui.toast(`操作失败：${firstLine(result.stderr || result.stdout)}`)
    }
  } catch (error) {
    $.ui.toast(`操作失败：${String(error)}`)
  } finally {
    await update($, changeBusy, () => false)
    await refresh($)
  }
}

async function commitChanges($: EngineInterface, text?: string) {
  if (await read($, changeBusy)) return
  const message = (text ?? (await read($, commitMessage))).trim()
  if (!message) {
    $.ui.toast('请先填写提交信息')
    return
  }
  const cwd = (await read($, selected)) || (await $.session.cwd())
  await update($, changeBusy, () => true)
  try {
    const result = await git($, cwd, ['commit', '-m', message])
    if (result.exitCode === 0) {
      await update($, commitMessage, () => '')
      $.ui.toast('已提交')
    } else {
      $.ui.toast(`提交失败：${firstLine(result.stderr || result.stdout)}`)
    }
  } catch (error) {
    $.ui.toast(`提交失败：${String(error)}`)
  } finally {
    await update($, changeBusy, () => false)
    await refresh($)
  }
}

async function aiCommit($: EngineInterface) {
  if (await read($, changeBusy)) return
  if (await read($, aiSubmit)) return
  await update($, aiSubmit, () => true)
  try {
    await $.command.run({ command: 'git-commit' })
    $.ui.toast('已调用 /git-commit，等待 AI 提交')
  } catch (error) {
    await update($, aiSubmit, () => false)
    $.ui.toast(`AI 提交失败：${String(error)}`)
  }
}

async function toggle($: EngineInterface, hash: string) {
  const current = await read($, expanded)
  toggleToken += 1
  const token = toggleToken
  if (current === hash) {
    await update($, expanded, () => null)
    await update($, files, () => [])
    await update($, fileBusy, () => false)
    return
  }
  await update($, expanded, () => hash)
  await update($, files, () => [])
  await update($, fileBusy, () => true)
  try {
    const cwd = (await read($, selected)) || (await $.session.cwd())
    const shown = await git($, cwd, [
      'show',
      '--name-status',
      '--format=',
      '--first-parent',
      hash,
    ])
    if (token !== toggleToken) return
    await update($, files, () => (shown.exitCode === 0 ? parseFiles(shown.stdout) : []))
  } catch {
    if (token === toggleToken) await update($, files, () => [])
  } finally {
    if (token === toggleToken) await update($, fileBusy, () => false)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'git-timeline', description: '打开 Git 时间线面板' })
    try {
      const probe = await git($, e.cwd, ['rev-parse', '--is-inside-work-tree'])
      if (probe.exitCode === 0 && probe.stdout.trim() === 'true') {
        await refresh($, e.cwd)
        const opened = await $.ui.open({ id: PANE, title: 'Git 时间线' })
        if (!opened.isPlaced) {
          $.ui.log(`Git 时间线等待放置：${opened.reason}`, { to: 'debug' })
        }
        $.clock.every(REFRESH_MS, () => {
          void refreshIfShown($)
        })
      }
    } catch (error) {
      $.ui.log(`Git 时间线初始化失败：${String(error)}`, { to: 'debug' })
    }
    return next(e)
  })

  on('command.run', { command: 'git-timeline' }, async $ => {
    const opened = await $.ui.open({ id: PANE, title: 'Git 时间线' })
    await refresh($)
    return {
      text: opened.isPlaced ? 'Git 时间线已打开。' : `面板未能放置：${opened.reason}`,
    }
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (await read($, aiSubmit)) await update($, aiSubmit, () => false)
    void refreshIfShown($)
    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Select } = $.ui.resolve(e)
    const [
      list,
      head,
      openHash,
      changed,
      loadingFiles,
      loading,
      tree,
      errorText,
      trees,
      current,
      pullingNow,
      note,
      openModeNow,
      workingNow,
      message,
      busyNow,
      aiSubmitNow,
      openDiff,
      diffTextNow,
      diffBusyNow,
      diffNoteNow,
    ] = await Promise.all([
      read($, commits),
      read($, branch),
      read($, expanded),
      read($, files),
      read($, fileBusy),
      read($, isBusy),
      read($, isTree),
      read($, failure),
      read($, worktrees),
      read($, selected),
      read($, pulling),
      read($, pullNote),
      read($, openMode),
      read($, working),
      read($, commitMessage),
      read($, changeBusy),
      read($, aiSubmit),
      read($, diffTarget),
      read($, diffText),
      read($, diffBusy),
      read($, diffNote),
    ])

    const stagedFiles = workingNow.filter(one => one.isStaged)
    const unstagedFiles = workingNow.filter(one => !one.isStaged)
    const stagedRows = buildRows(
      stagedFiles.map(one => ({ status: one.status, path: one.path })),
    )
    const unstagedRows = buildRows(
      unstagedFiles.map(one => ({ status: one.status, path: one.path })),
    )
    const oldPathByPath = new Map<string, string>()
    for (const file of workingNow) {
      if (file.oldPath) oldPathByPath.set(file.path, file.oldPath)
    }

    const options =
      trees.length > 0
        ? trees.map(one => ({ value: one.path, label: one.label }))
        : [{ value: current, label: current || '当前检出' }]

    const diffLines =
      diffTextNow.length > 0
        ? diffTextNow.replace(/\n$/, '').split('\n')
        : []
    const diffRows = diffLines.slice(0, MAX_DIFF_LINES)
    const diffTruncated = diffLines.length > MAX_DIFF_LINES
    const diffRow = (line: string, index: number) => {
      const header = isDiffHeader(line)
      const added = !header && line.startsWith('+')
      const removed = !header && line.startsWith('-')
      return (
        <Text
          key={`diff:${index}`}
          mono
          dimColor={header || line.startsWith('@@')}
          color={added ? 'diffAdded' : removed ? 'diffRemoved' : undefined}
        >
          {line === '' ? ' ' : line}
        </Text>
      )
    }

    const fileRow = (
      file: {
        status: string
        name: string
        path: string
        depth?: number
      },
      commit: GitCommit,
    ) => {
      const indent = (file.depth ?? 0) * 2
      const isDiffMode = openModeNow === 'diff'
      if (file.status === 'D' && !isDiffMode) {
        return (
          <Box
            key={`file:${file.path}`}
            flexDirection="row"
            gap={1}
            marginLeft={indent}
          >
            <Text color={statusColor(file.status)} weight="semibold">
              {file.status}
            </Text>
            <Text mono>{file.name}</Text>
          </Box>
        )
      }
      return (
        <Box key={`file:${file.path}`} marginLeft={indent}>
          <Button
            key={`open:${file.path}`}
            plain
            onPress={() =>
              isDiffMode
                ? openCommitDiff($, commit, file.path)
                : openInClient($, file.path)
            }
          >
            <Text color={statusColor(file.status)} weight="semibold">
              {file.status}
            </Text>
            <Text> </Text>
            <Text mono>{file.name}</Text>
          </Button>
        </Box>
      )
    }

    const changeRow = (row: TreeRow, isStaged: boolean) => {
      const action = isStaged ? '-' : '+'
      const key = `${isStaged ? 'unstage' : 'stage'}:${row.path}`
      const indent = row.depth * 2
      if (row.kind === 'dir') {
        return (
          <Box
            key={`${key}:dir`}
            flexDirection="row"
            gap={1}
            marginLeft={indent}
            alignItems="center"
          >
            <Button
              key={key}
              plain
              dimColor
              onPress={() => applyChange($, row.path, isStaged)}
            >
              {action}
            </Button>
            <Text dimColor>{row.name}/</Text>
          </Box>
        )
      }
      return (
        <Box
          key={`${key}:file`}
          flexDirection="row"
          gap={1}
          marginLeft={indent}
          alignItems="center"
        >
          <Button
            key={key}
            plain
            dimColor
            onPress={() =>
              applyChange(
                $,
                row.path,
                isStaged,
                oldPathByPath.get(row.path) ?? '',
              )
            }
          >
            {action}
          </Button>
          <Button
            key={`work:${isStaged ? 'staged' : 'unstaged'}:${row.path}`}
            plain
            onPress={() => openWorkingDiff($, row.path)}
          >
            <Text color={statusColor(row.status)} weight="semibold">
              {row.status}
            </Text>
            <Text> </Text>
            <Text mono>{row.name}</Text>
          </Button>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" alignItems="center" gap={2} flexWrap="wrap">
          <Select
            key="worktree"
            label="检出"
            options={options}
            value={current || options[0]?.value}
            onSelect={value => {
              void switchWorktree($, value)
            }}
          />
          <Button key="pull-one" plain dimColor onPress={() => pullOne($)}>
            {pullingNow ? '拉取中…' : '拉取本检出'}
          </Button>
          <Button key="pull-all" plain dimColor onPress={() => pullAll($)}>
            {pullingNow ? '拉取中…' : '全部拉取'}
          </Button>
        </Box>

        <Box flexDirection="row" alignItems="center" gap={2} flexWrap="wrap">
          <Box flexDirection="row" alignItems="center" gap={1} flexShrink={0}>
            <Text color={head ? 'success' : 'subtle'} weight="semibold">
              {head || '未知分支'}
            </Text>
            <Text dimColor>·</Text>
            <Text dimColor>{list.length} 个提交</Text>
          </Box>
          <Box flexDirection="row" alignItems="center" gap={2} flexWrap="wrap">
            <Button
              key="view"
              plain
              dimColor
              onPress={() => update($, isTree, value => !value)}
            >
              {tree ? '列表' : '树状'}
            </Button>
            <Button
              key="open-mode"
              plain
              dimColor
              onPress={() =>
                update($, openMode, mode => (mode === 'diff' ? 'content' : 'diff'))
              }
            >
              {openModeNow === 'diff' ? '提交文件：diff' : '提交文件：内容'}
            </Button>
            <Button key="refresh" plain dimColor onPress={() => refresh($)}>
              {loading ? '刷新中…' : '刷新'}
            </Button>
            <Button
              key="close"
              plain
              dimColor
              onPress={() => $.ui.close({ id: PANE })}
            >
              关闭
            </Button>
          </Box>
        </Box>

        {note && <Text dimColor>{note}</Text>}
        {errorText && <Text color="warning">{errorText}</Text>}

        <Box flexDirection="column" gap={1}>
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Text color="subtle">▍</Text>
            <Text weight="semibold">工作区</Text>
          </Box>

          <Box flexDirection="row" alignItems="center" gap={1} flexWrap="wrap">
            <Box flexGrow={1} minWidth={12}>
              <Input
                key="commit-message"
                placeholder="提交信息"
                value={message}
                onInput={value => update($, commitMessage, () => value)}
                onSubmit={value => commitChanges($, value)}
              />
            </Box>
            <Button key="commit" plain onPress={() => commitChanges($)}>
              {busyNow ? '处理中…' : '提交'}
            </Button>
            <Button key="ai-commit" plain dimColor onPress={() => aiCommit($)}>
              {aiSubmitNow ? 'AI 提交中…' : 'AI 提交'}
            </Button>
          </Box>

          {stagedFiles.length > 0 && (
            <Box flexDirection="column" gap={1}>
              <Box flexDirection="row" alignItems="center" gap={1}>
                <Text color="success">▍</Text>
                <Text dimColor>暂存的更改（{stagedFiles.length}）</Text>
              </Box>
              <Box flexDirection="column">
                {stagedRows.map(row => changeRow(row, true))}
              </Box>
            </Box>
          )}

          {unstagedFiles.length > 0 && (
            <Box flexDirection="column" gap={1}>
              <Box flexDirection="row" alignItems="center" gap={1}>
                <Text color="warning">▍</Text>
                <Text dimColor>更改（{unstagedFiles.length}）</Text>
              </Box>
              <Box flexDirection="column">
                {unstagedRows.map(row => changeRow(row, false))}
              </Box>
            </Box>
          )}
        </Box>

        <Box flexDirection="column" gap={1}>
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Text color="subtle">▍</Text>
            <Text weight="semibold">提交历史</Text>
          </Box>
          <Box flexDirection="column">
            {list.map((commit, index) => {
              const isOpen = openHash === commit.hash
              return (
                <Box key={commit.hash} flexDirection="column">
                  <Box
                    flexDirection="row"
                    alignItems="center"
                    gap={2}
                    flexWrap="nowrap"
                  >
                    <Box
                      flexDirection="row"
                      alignItems="center"
                      gap={1}
                      flexGrow={1}
                      flexShrink={1}
                      minWidth={0}
                      overflow="hidden"
                    >
                      <Box flexShrink={0}>
                        {/* 第一个提交即当前检出的 HEAD。 */}
                        <Text color={index === 0 ? 'success' : 'subtle'}>
                          {index === 0 ? '●' : '○'}
                        </Text>
                      </Box>
                      <Box flexShrink={1} minWidth={0} overflow="hidden">
                        <Button
                          key={`commit:${commit.hash}`}
                          plain
                          onPress={() => toggle($, commit.hash)}
                        >
                          <Text dimColor mono>
                            {commit.short}
                          </Text>
                          <Text>  </Text>
                          <Text
                            wrap="truncate-end"
                            weight={isOpen ? 'semibold' : undefined}
                          >
                            {commit.subject}
                          </Text>
                        </Button>
                      </Box>
                    </Box>
                    <Box
                      flexDirection="row"
                      alignItems="center"
                      gap={1}
                      flexShrink={0}
                    >
                      <Text dimColor>{commit.author}</Text>
                      <Text dimColor>·</Text>
                      <Text dimColor>{commit.date}</Text>
                    </Box>
                  </Box>
                  {isOpen && (
                    <Box
                      key={`expanded:${commit.hash}`}
                      flexDirection="column"
                      marginLeft={2}
                      marginTop={1}
                      marginBottom={1}
                      borderStyle="round"
                      borderColor="subtle"
                      paddingX={1}
                      gap={1}
                    >
                      {/* 点击展开后显示完整提交信息（含正文）。 */}
                      <Box flexDirection="column">
                        <Text weight="semibold">{commit.subject}</Text>
                        {commit.body.length > 0 && <Text>{commit.body}</Text>}
                        <Text dimColor>
                          {`${commit.hash}  ${commit.author}  ${commit.date}`}
                        </Text>
                      </Box>

                      <Box flexDirection="column">
                        {loadingFiles && <Text dimColor>读取中…</Text>}
                        {!loadingFiles && changed.length === 0 && (
                          <Text dimColor>无文件变更</Text>
                        )}
                        {!loadingFiles &&
                          changed.length > 0 &&
                          (tree
                            ? buildRows(changed).map(row =>
                                row.kind === 'dir' ? (
                                  <Box
                                    key={`dir:${row.depth}:${row.name}`}
                                    marginLeft={row.depth * 2}
                                  >
                                    <Text dimColor>{row.name}/</Text>
                                  </Box>
                                ) : (
                                  fileRow(row, commit)
                                ),
                              )
                            : changed.map(file =>
                                fileRow(
                                  {
                                    status: file.status,
                                    name: file.path,
                                    path: file.path,
                                  },
                                  commit,
                                ),
                              ))}
                      </Box>

                      {openDiff?.hash === commit.hash && (
                        <Box flexDirection="column">
                          <Box
                            flexDirection="row"
                            alignItems="center"
                            gap={1}
                            flexWrap="wrap"
                          >
                            <Text color="subtle">▍</Text>
                            <Text weight="semibold">提交 diff</Text>
                            <Text dimColor mono>
                              {openDiff.path}
                            </Text>
                            <Text dimColor>{openDiff.short}</Text>
                            <Button
                              key="diff-close"
                              plain
                              dimColor
                              onPress={() => closeCommitDiff($)}
                            >
                              关闭
                            </Button>
                          </Box>
                          {diffBusyNow && <Text dimColor>读取中…</Text>}
                          {!diffBusyNow && diffNoteNow && (
                            <Text color="warning">{diffNoteNow}</Text>
                          )}
                          {!diffBusyNow && diffLines.length === 0 && !diffNoteNow && (
                            <Text dimColor>该提交没有此文件的改动</Text>
                          )}
                          {!diffBusyNow &&
                            diffRows.map((line, index) => diffRow(line, index))}
                          {!diffBusyNow && diffTruncated && (
                            <Text dimColor>仅显示前 {MAX_DIFF_LINES} 行</Text>
                          )}
                        </Box>
                      )}
                    </Box>
                  )}
                </Box>
              )
            })}
          </Box>
        </Box>
      </Box>
    )
  })
}
