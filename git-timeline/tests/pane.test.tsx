import { expect, test } from 'claude-code/testing'

import { absolutePath, buildRows, parseWorktrees } from '../hooks/register'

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
            shape: 'commits-1',
            value: [
              {
                hash: 'abc123def',
                short: 'abc123d',
                date: '12-03 14:30',
                author: '阿明',
                subject: '增加作者列',
              },
              {
                hash: 'def456abc',
                short: 'def456a',
                date: '12-02 09:05',
                author: 'chen',
                subject: '修复空态',
              },
            ],
          },
          version: 1,
        },
      }
    }
    return { value: { value: undefined, version: 0 } }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: '阿明' }))?.text).toBe('阿明')
  expect((await ui.find({ type: 'Text', text: 'chen' }))?.text).toBe('chen')
  expect((await ui.find({ type: 'Text', text: '12-03 14:30' }))?.text).toBe(
    '12-03 14:30',
  )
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
