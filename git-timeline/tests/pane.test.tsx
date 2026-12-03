import { expect, test } from 'claude-code/testing'

import {
  absolutePath,
  buildRows,
  parseCommits,
  parseStatus,
  parseWorktrees,
} from '../hooks/register'

const PANE = {
  plugin: 'git-timeline',
  component: 'Pane',
  requestId: 'git-timeline',
  props: {
    title: 'Git 时间线',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('面板在桌面端与终端都画出表头和空态', async $ => {
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ type: 'Text', text: '未知分支' }))?.text).toBe('未知分支')
    expect((await ui.find({ type: 'Text', text: /0 个提交/ }))?.text).toBe('0 个提交')

    await ui.unmount()
  }
})

test('提交行在右侧显示作者与日期列', async ($, on) => {
  on('state.get', (_, e) => {
    if (e.key === 'commits') {
      return {
        value: {
          value: {
            shape: 'commits-2',
            value: [
              {
                hash: 'abc123def',
                short: 'abc123d',
                date: '12-03 14:30',
                author: '阿明',
                subject: '增加作者列',
                body: '为了在提交行右侧显示作者。',
              },
              {
                hash: 'def456abc',
                short: 'def456a',
                date: '12-02 09:05',
                author: 'chen',
                subject: '修复空态',
                body: '',
              },
            ],
          },
          version: 1,
        },
      }
    }
    return { value: { value: undefined, version: 0 } }
  })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ type: 'Text', text: '阿明' }))?.text).toBe('阿明')
    expect((await ui.find({ type: 'Text', text: 'chen' }))?.text).toBe('chen')
    expect((await ui.find({ type: 'Text', text: '12-03 14:30' }))?.text).toBe(
      '12-03 14:30',
    )
    await ui.unmount()
  }
})

test('点击提交展开完整标题、正文与提交信息', async ($, on) => {
  const clicked = {
    hash: 'abc123def4567890abcdef',
    short: 'abc123d',
    date: '12-03 14:30',
    author: '阿明',
    subject: '一个很长很长、长到需要在行内用省略号截断的提交标题',
    body: '第一段正文\n第二段正文',
  }
  // 只给尚未写入的值播种；写入交给引擎底层的 state，页面才会重绘。
  const seeds = new Map<string, { value: unknown; version: number }>([
    ['commits', { value: { shape: 'commits-2', value: [clicked] }, version: 1 }],
  ])

  on('state.get', async ($, e, next) => {
    const result = (await next(e)) as {
      value: { value: unknown; version: number }
    }
    if (result.value.value !== undefined) return result
    const seed = seeds.get(e.key)
    return seed ? { value: seed } : result
  })
  on('session.cwd', () => ({ value: '/repo' }))
  on('process.run', () => ({
    value: {
      exitCode: 0,
      stdout: '',
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  // 未点击时只显示单行标题，完整信息不可见。
  expect(
    await ui.find({ type: 'Text', text: '第一段正文\n第二段正文' }),
  ).toBeUndefined()

  await ui.press({ key: `commit:${clicked.hash}` })

  expect(
    (await ui.find({ type: 'Text', text: '第一段正文\n第二段正文' }))?.text,
  ).toBe('第一段正文\n第二段正文')
  expect(
    (
      await ui.find({
        type: 'Text',
        text: 'abc123def4567890abcdef  阿明  12-03 14:30',
      })
    )?.text,
  ).toBe('abc123def4567890abcdef  阿明  12-03 14:30')
  // 标题在行内与展开区各出现一次。
  expect(
    (await ui.findAll({ type: 'Text', text: clicked.subject })).length,
  ).toBe(2)

  // 再次点击收起。
  await ui.press({ key: `commit:${clicked.hash}` })
  expect(
    await ui.find({ type: 'Text', text: '第一段正文\n第二段正文' }),
  ).toBeUndefined()
  await ui.unmount()
})

test('提交文件打开方式在内容与 diff 之间切换', async $ => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect((await ui.find({ key: 'open-mode' }))?.text).toBe('提交文件：内容')
  await ui.press({ key: 'open-mode' })
  expect((await ui.find({ key: 'open-mode' }))?.text).toBe('提交文件：diff')
  await ui.unmount()
})

test('点击工作区文件在桌面端 Changes 面板定位到该文件', async ($, on) => {
  const calls: Array<Record<string, unknown>> = []

  on('state.get', (_, e) => {
    switch (e.key) {
      case 'working':
        return {
          value: {
            value: {
              shape: 'working-1',
              value: [
                { path: 'src/a.ts', oldPath: '', status: 'M', isStaged: false },
              ],
            },
            version: 1,
          },
        }
      case 'root':
        return { value: { value: { shape: 'root-1', value: '/repo' }, version: 1 } }
      default:
        return { value: { value: undefined, version: 0 } }
    }
  })
  on('tool.call', (_, e) => {
    calls.push(e as unknown as Record<string, unknown>)
    return { result: {} }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'work:unstaged:src/a.ts' })

  expect(calls.length).toBe(1)
  expect(calls[0]?.tool).toBe('mcp__ccd_view__show_pane')
  expect(calls[0]?.pane).toBe('diff')
  expect(calls[0]?.path).toBe('/repo/src/a.ts')
  expect(calls[0]?.diff_scope).toBeUndefined()
  await ui.unmount()
})

const COMMIT = {
  hash: 'abc123def456',
  short: 'abc123d',
  date: '12-03 14:30',
  author: '阿明',
  subject: '增加作者列',
  body: '',
}

test('内容模式下点击文件在客户端 Files 面板打开', async ($, on) => {
  const calls: Array<Record<string, unknown>> = []

  on('state.get', (_, e) => {
    switch (e.key) {
      case 'commits':
        return {
          value: { value: { shape: 'commits-2', value: [COMMIT] }, version: 1 },
        }
      case 'expanded':
        return {
          value: {
            value: { shape: 'expanded-1', value: COMMIT.hash },
            version: 1,
          },
        }
      case 'files':
        return {
          value: {
            value: { shape: 'files-1', value: [{ status: 'M', path: 'src/a.ts' }] },
            version: 1,
          },
        }
      case 'openMode':
        return {
          value: { value: { shape: 'openMode-1', value: 'content' }, version: 1 },
        }
      case 'root':
        return { value: { value: { shape: 'root-1', value: '/repo' }, version: 1 } }
      default:
        return { value: { value: undefined, version: 0 } }
    }
  })
  on('tool.call', (_, e) => {
    calls.push(e as unknown as Record<string, unknown>)
    return { result: {} }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'open:src/a.ts' })

  expect(calls.length).toBe(1)
  expect(calls[0]?.tool).toBe('mcp__ccd_view__show_pane')
  expect(calls[0]?.pane).toBe('file')
  expect(calls[0]?.path).toBe('/repo/src/a.ts')
  await ui.unmount()
})

test('diff 模式下点击文件在面板内显示该提交的 diff', async ($, on) => {
  const runs: string[][] = []
  // 只给尚未写入的值播种；写入交给引擎底层的 state，页面才会重绘。
  const seeds = new Map<string, { value: unknown; version: number }>([
    ['commits', { value: { shape: 'commits-2', value: [COMMIT] }, version: 1 }],
    [
      'expanded',
      { value: { shape: 'expanded-1', value: COMMIT.hash }, version: 1 },
    ],
    [
      'files',
      {
        value: { shape: 'files-1', value: [{ status: 'M', path: 'src/a.ts' }] },
        version: 1,
      },
    ],
    ['openMode', { value: { shape: 'openMode-1', value: 'diff' }, version: 1 }],
    ['selected', { value: { shape: 'selected-1', value: '/repo' }, version: 1 }],
  ])

  on('state.get', async ($, e, next) => {
    const result = (await next(e)) as {
      value: { value: unknown; version: number }
    }
    if (result.value.value !== undefined) return result
    const seed = seeds.get(e.key)
    return seed ? { value: seed } : result
  })
  on('session.cwd', () => ({ value: '/repo' }))
  on('process.run', (_, e) => {
    runs.push([...e.argv])
    return {
      value: {
        exitCode: 0,
        stdout: e.argv.includes('show')
          ? [
              'diff --git a/src/a.ts b/src/a.ts',
              '--- a/src/a.ts',
              '+++ b/src/a.ts',
              '@@ -1,2 +1,2 @@',
              '-old line',
              '+new line',
              ' context',
              '',
            ].join('\n')
          : '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'open:src/a.ts' })

  expect(runs.map(argv => argv.join(' '))).toContain(
    `git -C /repo show --format= --no-color --first-parent -U3 ${COMMIT.hash} -- src/a.ts`,
  )
  expect((await ui.find({ type: 'Text', text: '+new line' }))?.text).toBe(
    '+new line',
  )
  expect((await ui.find({ type: 'Text', text: '-old line' }))?.text).toBe(
    '-old line',
  )
  expect((await ui.find({ type: 'Text', text: '提交 diff' }))?.text).toBe(
    '提交 diff',
  )

  await ui.press({ key: 'open:src/a.ts' })
  expect(await ui.find({ type: 'Text', text: '+new line' })).toBeUndefined()
  await ui.unmount()
})

test('parseCommits 解析跨行正文并按记录分隔', () => {
  const FS = '\u001f'
  const RS = '\u001e'
  const stdout = [
    `aaa111${FS}aaa111${FS}12-03 14:30${FS}阿明${FS}标题一${FS}正文第一行\n正文第二行\n`,
    RS,
    `\nbbb222${FS}bbb222${FS}12-02 09:05${FS}chen${FS}标题二${FS}${RS}`,
  ].join('')

  const list = parseCommits(stdout)

  expect(list.map(one => `${one.short}|${one.subject}|${one.body}`)).toEqual([
    'aaa111|标题一|正文第一行\n正文第二行',
    'bbb222|标题二|',
  ])
})

test('parseStatus 拆出暂存、未暂存与未跟踪条目', () => {
  const list = parseStatus(
    ['MM a.txt', 'R  new.txt', 'old.txt', '?? untracked.txt', ''].join('\0'),
  )

  expect(
    list.map(one => `${one.isStaged}:${one.status}:${one.path}:${one.oldPath}`),
  ).toEqual([
    'true:M:a.txt:',
    'false:M:a.txt:',
    'true:R:new.txt:old.txt',
    'false:U:untracked.txt:',
  ])
})

test('工作区显示暂存/未暂存文件与提交入口', async ($, on) => {
  on('state.get', (_, e) => {
    if (e.key === 'working') {
      return {
        value: {
          value: {
            shape: 'working-1',
            value: [
              { path: 'src/a.ts', oldPath: '', status: 'M', isStaged: false },
              { path: 'docs/b.md', oldPath: '', status: 'A', isStaged: true },
              { path: 'lib', oldPath: '', status: 'M', isStaged: false },
            ],
          },
          version: 1,
        },
      }
    }
    if (e.key === 'commitMessage') {
      return {
        value: { value: { shape: 'commitMessage-1', value: '修复登录' }, version: 1 },
      }
    }
    return { value: { value: undefined, version: 0 } }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect((await ui.find({ type: 'Text', text: '暂存的更改（1）' }))?.text).toBe(
    '暂存的更改（1）',
  )
  expect((await ui.find({ type: 'Text', text: '更改（2）' }))?.text).toBe('更改（2）')
  expect((await ui.find({ type: 'Text', text: /a\.ts/ }))?.text).toBe('a.ts')
  expect((await ui.find({ type: 'Text', text: /b\.md/ }))?.text).toBe('b.md')
  expect((await ui.find({ type: 'Text', text: 'lib' }))?.text).toBe('lib')
  expect((await ui.find({ key: 'stage:src/a.ts' }))?.text).toBe('+')
  expect((await ui.find({ key: 'stage:src' }))?.text).toBe('+')
  expect((await ui.find({ key: 'unstage:docs/b.md' }))?.text).toBe('-')
  expect((await ui.find({ key: 'commit-message' }))).toBeDefined()
  expect((await ui.find({ key: 'commit' }))?.text).toBe('提交')
  expect((await ui.find({ key: 'ai-commit' }))?.text).toBe('AI 提交')
  await ui.unmount()
})

test('点击 AI 提交直接运行 /git-commit 命令', async ($, on) => {
  const commands: string[] = []
  const stored = new Map<string, { value: unknown; version: number }>([
    ['selected', { value: { shape: 'selected-1', value: '/repo' }, version: 1 }],
  ])
  const held = (key: string) =>
    stored.get(key) ?? { value: undefined, version: 0 }

  on('state.get', (_, e) => ({ value: held(e.key) }))
  on('state.set', (_, e) => {
    const current = held(e.key)
    if (e.ifVersion !== undefined && e.ifVersion !== current.version) {
      return { value: { isSet: false, version: current.version } }
    }
    const version = current.version + 1
    stored.set(e.key, { value: e.value, version })
    return { value: { isSet: true, version } }
  })
  on('session.cwd', () => ({ value: '/repo' }))
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text ?? ''))
    return { value: undefined }
  })
  on('command.run', { command: 'git-commit' }, (_, e) => {
    commands.push(e.command)
    return { text: '' }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'ai-commit' })

  expect(commands).toEqual(['git-commit'])
  expect(toasts).toEqual(['已调用 /git-commit，等待 AI 提交'])
  await ui.unmount()
})

test('点击提交把输入框内容交给 git commit', async ($, on) => {
  const runs: string[][] = []
  const stored = new Map<string, { value: unknown; version: number }>([
    [
      'commitMessage',
      { value: { shape: 'commitMessage-1', value: '修复登录' }, version: 1 },
    ],
    ['selected', { value: { shape: 'selected-1', value: '/repo' }, version: 1 }],
  ])
  const held = (key: string) =>
    stored.get(key) ?? { value: undefined, version: 0 }

  on('state.get', (_, e) => ({ value: held(e.key) }))
  on('state.set', (_, e) => {
    const current = held(e.key)
    if (e.ifVersion !== undefined && e.ifVersion !== current.version) {
      return { value: { isSet: false, version: current.version } }
    }
    const version = current.version + 1
    stored.set(e.key, { value: e.value, version })
    return { value: { isSet: true, version } }
  })
  on('session.cwd', () => ({ value: '/repo' }))
  on('ui.toast', () => ({ value: undefined }))
  on('process.run', (_, e) => {
    runs.push([...e.argv])
    return {
      value: {
        exitCode: 0,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'commit' })

  expect(runs.map(argv => argv.join(' '))).toContain(
    'git -C /repo commit -m 修复登录',
  )
  await ui.unmount()
})

test('点击 + 暂存文件，点击 - 取消暂存', async ($, on) => {
  const runs: string[][] = []
  const stored = new Map<string, { value: unknown; version: number }>([
    [
      'working',
      {
        value: {
          shape: 'working-1',
          value: [
            { path: 'src/a.ts', oldPath: '', status: 'M', isStaged: false },
            { path: 'docs/b.md', oldPath: '', status: 'A', isStaged: true },
          ],
        },
        version: 1,
      },
    ],
    ['selected', { value: { shape: 'selected-1', value: '/repo' }, version: 1 }],
  ])
  const held = (key: string) =>
    stored.get(key) ?? { value: undefined, version: 0 }

  on('state.get', (_, e) => ({ value: held(e.key) }))
  on('state.set', (_, e) => {
    const current = held(e.key)
    if (e.ifVersion !== undefined && e.ifVersion !== current.version) {
      return { value: { isSet: false, version: current.version } }
    }
    const version = current.version + 1
    stored.set(e.key, { value: e.value, version })
    return { value: { isSet: true, version } }
  })
  on('session.cwd', () => ({ value: '/repo' }))
  on('ui.toast', () => ({ value: undefined }))
  on('process.run', (_, e) => {
    runs.push([...e.argv])
    return {
      value: {
        exitCode: 0,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'stage:src/a.ts' })
  await ui.press({ key: 'unstage:docs/b.md' })

  const commands = runs.map(argv => argv.join(' '))
  expect(commands).toContain('git -C /repo add -A -- src/a.ts')
  expect(commands).toContain('git -C /repo restore --staged -- docs/b.md')
  await ui.unmount()
})

test('buildRows 把文件列表组织成按目录分层的行', () => {
  const rows = buildRows([
    { status: 'M', path: 'docs/a.md' },
    { status: 'A', path: 'docs/b/c.ts' },
    { status: 'D', path: 'README.md' },
    { status: 'R', path: 'old/name.ts → new/name.ts' },
  ])

  expect(rows.map(row => `${row.kind}:${row.name}:${row.depth}`)).toEqual([
    'dir:docs:0',
    'dir:b:1',
    'file:c.ts:2',
    'file:a.md:1',
    'dir:new:0',
    'file:name.ts:1',
    'file:README.md:0',
  ])
})

test('buildRows 合并只有一个子目录且没有文件的目录链', () => {
  const rows = buildRows([
    {
      status: 'M',
      path: 'mall-single-app/src/main/java/com/pg/mallApp/single/common/config/SecurityConfig.java',
    },
    {
      status: 'A',
      path: 'mall-single-app/src/main/java/com/pg/mallApp/single/member/controller/MemberPetReportController.java',
    },
  ])

  expect(rows.map(row => `${row.kind}:${row.name}:${row.depth}`)).toEqual([
    'dir:mall-single-app/src/main/java/com/pg/mallApp/single:0',
    'dir:common/config:1',
    'file:SecurityConfig.java:2',
    'dir:member/controller:1',
    'file:MemberPetReportController.java:2',
  ])
})

test('打开路径落在仓库根上，重命名取新路径', () => {
  expect(absolutePath('/repo', 'docs/a.md')).toBe('/repo/docs/a.md')
  expect(absolutePath('/repo', 'old/name.ts → new/name.ts')).toBe(
    '/repo/new/name.ts',
  )
  expect(absolutePath('', 'docs/a.md')).toBe('docs/a.md')
})

test('parseWorktrees 解析出主检出与 slot 标签', () => {
  const list = parseWorktrees(
    [
      'worktree /repo/mall',
      'HEAD abc123',
      'branch refs/heads/master',
      '',
      'worktree /repo/mall/.claude/worktrees/slot1',
      'HEAD def456',
      'branch refs/heads/slot1',
      '',
      'worktree /repo/mall/.claude/worktrees/feature-x',
      'HEAD 789abc',
      'detached',
      '',
    ].join('\n'),
  )

  expect(list.map(one => `${one.label}:${one.branch}:${one.isMain}`)).toEqual([
    '主检出:master:true',
    'slot1:slot1:false',
    'feature-x::false',
  ])
})
