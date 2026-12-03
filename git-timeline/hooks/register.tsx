import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { GitCommit, GitFileChange, WorktreeInfo } from '../types'

const PANE = 'git-timeline'
const FIELD = '\u001f'
const COMMIT_LIMIT = 60
const REFRESH_MS = 20_000
const GIT_TIMEOUT_MS = 10_000
const PULL_TIMEOUT_MS = 120_000

const commits = atom(
  { plugin: 'git-timeline', key: 'commits' } as const,
  [] as GitCommit[],
  { shape: 'commits-1' },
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

const failure = atom(
  { plugin: 'git-timeline', key: 'failure' } as const,
  null as string | null,
  { shape: 'failure-1' },
)

let refreshing = false
let toggleToken = 0

function parseCommits(stdout: string): GitCommit[] {
  return stdout
    .split('\n')
    .filter(line => line.length > 0)
    .map(line => {
      const parts = line.split(FIELD)
      return {
        hash: parts[0] ?? '',
        short: parts[1] ?? '',
        date: parts[2] ?? '',
        author: parts[3] ?? '',
        subject: parts.slice(4).join(FIELD),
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

function statusColor(status: string): string {
  if (status === 'A') return 'diffAdded'
  if (status === 'D') return 'diffRemoved'
  if (status === 'M') return 'warning'
  return 'subtle'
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

type TreeDir = { name: string; dirs: TreeDir[]; files: TreeLeaf[] }
type TreeLeaf = { name: string; status: string; path: string }

type TreeRow =
  | { kind: 'dir'; name: string; depth: number }
  | { kind: 'file'; name: string; depth: number; status: string; path: string }

function treePath(path: string): string {
  const arrow = path.indexOf(' → ')
  return arrow >= 0 ? path.slice(arrow + 3) : path
}

export function buildRows(changes: GitFileChange[]): TreeRow[] {
  const root: TreeDir = { name: '', dirs: [], files: [] }

  for (const change of changes) {
    const parts = treePath(change.path)
      .split('/')
      .filter(part => part.length > 0)
    const name = parts.pop() ?? change.path
    let dir = root
    for (const part of parts) {
      let next = dir.dirs.find(child => child.name === part)
      if (!next) {
        next = { name: part, dirs: [], files: [] }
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
      rows.push({ kind: 'dir', name: label, depth })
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
    const log = await git($, dir, [
      'log',
      '-n',
      String(COMMIT_LIMIT),
      `--pretty=format:%H${FIELD}%h${FIELD}%ad${FIELD}%an${FIELD}%s`,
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
    void refreshIfShown($)
    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Select } = $.ui.resolve(e)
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
    ])

    const options =
      trees.length > 0
        ? trees.map(one => ({ value: one.path, label: one.label }))
        : [{ value: current, label: current || '当前检出' }]

    const fileRow = (file: {
      status: string
      name: string
      path: string
      depth?: number
    }) => {
      const indent = (file.depth ?? 0) * 2
      if (file.status === 'D') {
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
          <Button key={`open:${file.path}`} plain onPress={() => openInClient($, file.path)}>
            <Text color={statusColor(file.status)} weight="semibold">
              {file.status}
            </Text>
            <Text> </Text>
            <Text mono>{file.name}</Text>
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
          <Button key="pull-one" plain onPress={() => pullOne($)}>
            {pullingNow ? '拉取中…' : '拉取本检出'}
          </Button>
          <Button key="pull-all" plain onPress={() => pullAll($)}>
            {pullingNow ? '拉取中…' : '全部拉取'}
          </Button>
        </Box>

        <Box flexDirection="row" alignItems="center" gap={2} flexWrap="wrap">
          <Text weight="semibold">{head || '未知分支'}</Text>
          <Text dimColor>{list.length} 个提交</Text>
          <Button key="view" plain onPress={() => update($, isTree, value => !value)}>
            {tree ? '列表' : '树状'}
          </Button>
          <Button key="refresh" plain onPress={() => refresh($)}>
            {loading ? '刷新中…' : '刷新'}
          </Button>
          <Button key="close" plain onPress={() => $.ui.close({ id: PANE })}>
            关闭
          </Button>
        </Box>

        {note && <Text dimColor>{note}</Text>}
        {errorText && <Text color="warning">{errorText}</Text>}

        <Box flexDirection="column">
          {list.map(commit => (
            <Box key={commit.hash} flexDirection="column">
              <Box flexDirection="row" justifyContent="space-between" gap={2}>
                <Button
                  key={`commit:${commit.hash}`}
                  plain
                  onPress={() => toggle($, commit.hash)}
                >
                  <Text dimColor mono>
                    {commit.short}
                  </Text>
                  <Text>  </Text>
                  <Text wrap="truncate-end">{commit.subject}</Text>
                </Button>
                <Box flexDirection="row" gap={2} flexShrink={0}>
                  <Text dimColor>{commit.author}</Text>
                  <Text dimColor>{commit.date}</Text>
                </Box>
              </Box>
              {openHash === commit.hash && (
                <Box flexDirection="column" marginLeft={2}>
                  {loadingFiles && <Text dimColor>读取中…</Text>}
                  {!loadingFiles && changed.length === 0 && <Text dimColor>无文件变更</Text>}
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
                            fileRow(row)
                          ),
                        )
                      : changed.map(file =>
                          fileRow({ status: file.status, name: file.path, path: file.path }),
                        ))}
                </Box>
              )}
            </Box>
          ))}
        </Box>
      </Box>
    )
  })
}
