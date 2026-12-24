import { describe, expect, it } from 'vitest'
import type { BackgroundTask, HostedSessionSnapshot, LiveBlock } from '@/types/hosting'
import type { ToolCallEntry, ToolDetail, TranscriptEntry } from '@/utils/sessions/transcript'
import { nowOf, recentOf, runningOf, todoCountOf, todosOf } from '@/renderer/session/pane/activity-model'

const START = '2026-01-01T00:00:00.000Z'
const CHECK = 'node scripts/checks.ts'

interface SnapshotOptions {
  readonly phase?: HostedSessionSnapshot['phase']
  readonly permissions?: readonly { readonly requestedAt: string }[]
  readonly tasks?: readonly BackgroundTask[]
}

function snapshot(options: SnapshotOptions = {}): HostedSessionSnapshot {
  return {
    phase: options.phase ?? 'streaming',
    startedAt: START,
    pendingPermissions: (options.permissions ?? []).map((permission, index) => ({ permissionId: `p${String(index)}`, toolName: 'Bash', interaction: null, ...permission })),
    backgroundTasks: options.tasks ?? [],
  } as unknown as HostedSessionSnapshot
}

interface CallOptions {
  readonly at?: number
  readonly running?: boolean
  readonly parent?: string
  readonly detail?: ToolDetail
  readonly diff?: { readonly path: string; readonly additions: number; readonly deletions: number }
  readonly toolUseId?: string
  readonly headline?: string
}

let counter = 0

function call(name: string, options: CallOptions = {}): ToolCallEntry {
  counter += 1
  const at = options.at ?? counter
  return {
    type: 'tool-call',
    uuid: `u${String(counter)}`,
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, at)).toISOString(),
    name,
    headline: options.headline ?? `${name}-${String(counter)}`,
    input: { text: '', omittedChars: 0 },
    result: options.running === true ? null : { isError: false, payload: { text: '', omittedChars: 0 } },
    diff: options.diff === undefined ? null : { ...options.diff, isNewFile: false, hunks: [] },
    ...(options.detail === undefined ? {} : { detail: options.detail }),
    ...(options.parent === undefined ? {} : { parentToolUseId: options.parent }),
    ...(options.toolUseId === undefined ? {} : { toolUseId: options.toolUseId }),
  }
}

function bash(command: string, options: CallOptions & { readonly exitCode?: number } = {}): ToolCallEntry {
  return call('Bash', { ...options, detail: { kind: 'bash', command, exitCode: options.exitCode ?? 0, interrupted: false } })
}

function todos(items: readonly { readonly content: string; readonly status: 'pending' | 'in_progress' | 'completed' }[], options: CallOptions = {}): ToolCallEntry {
  return call('TodoWrite', { ...options, detail: { kind: 'todos', items, droppedCount: 0 } })
}

function taskCreate(taskId: string, subject: string, options: CallOptions = {}): ToolCallEntry {
  return call('TaskCreate', { ...options, detail: { kind: 'task-item', op: 'create', taskId, subject, status: null } })
}

function taskUpdate(taskId: string, subject: string | null, status: 'pending' | 'in_progress' | 'completed' | 'deleted' | null, options: CallOptions = {}): ToolCallEntry {
  return call('TaskUpdate', { ...options, detail: { kind: 'task-item', op: 'update', taskId, subject, status } })
}

function subagent(options: CallOptions = {}): ToolCallEntry {
  return call('Task', { ...options, detail: { kind: 'task', description: 'Look around', subagentType: 'general' } })
}

function live(kind: LiveBlock['kind']): LiveBlock {
  return { blockId: 'b', kind, text: '', omittedChars: 0 }
}

const task = (taskId: string, toolUseId: string | null): BackgroundTask => ({ taskId, type: 'bash', description: 'dev', toolUseId })

describe('nowOf', () => {
  const finished = (): TranscriptEntry[] => [call('Read', { at: 10 })]

  it.each([
    ['ended', snapshot({ phase: 'ended' }), 'idle', null],
    ['starting', snapshot({ phase: 'starting' }), 'working', START],
    ['pending permission', snapshot({ permissions: [{ requestedAt: '2026-01-01T00:00:09.000Z' }, { requestedAt: '2026-01-01T00:00:05.000Z' }] }), 'needs-you', '2026-01-01T00:00:05.000Z'],
    ['interrupting', snapshot({ phase: 'interrupting' }), 'working', null],
    ['closing', snapshot({ phase: 'closing' }), 'working', null],
    ['ready', snapshot({ phase: 'ready' }), 'idle', null],
  ] as const)('%s', (_, input, tone, since) => {
    const view = nowOf(input, finished(), null, [])
    expect(view.tone).toBe(tone)
    if (since !== null) expect(view.since).toBe(since)
    else if (input.phase === 'ended') expect(view.since).toBeNull()
  })

  it('a permission beats a running call', () => {
    const view = nowOf(snapshot({ permissions: [{ requestedAt: START }] }), [call('Bash', { running: true })], null, [])
    expect(view.tone).toBe('needs-you')
    expect(view.detail).toBeNull()
  })

  it('a running call names its headline and start', () => {
    const running = call('Read', { running: true, at: 20, headline: 'src/a.ts' })
    const view = nowOf(snapshot(), [call('Read', { at: 10 }), running], null, [])
    expect(view).toMatchObject({ detail: 'src/a.ts', since: running.timestamp, tone: 'working' })
  })

  it('a running Bash matching a configured check reads differently from one that does not', () => {
    const plain = nowOf(snapshot(), [bash('ls', { running: true })], null, [CHECK])
    const check = nowOf(snapshot(), [bash(CHECK, { running: true })], null, [CHECK])
    expect(check.label).not.toBe(plain.label)
  })

  it('a finished call followed by a live thinking block reads thinking, not the call', () => {
    const thinking = nowOf(snapshot(), finished(), live('thinking'), [])
    const writing = nowOf(snapshot(), finished(), live('text'), [])
    const bare = nowOf(snapshot(), finished(), null, [])
    expect(new Set([thinking.label, writing.label, bare.label]).size).toBe(3)
    expect(thinking.detail).toBeNull()
  })

  it('ignores a subagent-nested running call', () => {
    const nested = call('Bash', { running: true, parent: 'x' })
    expect(nowOf(snapshot(), [nested], null, []).detail).toBeNull()
  })
})

describe('todosOf', () => {
  const one = [{ content: 'a', status: 'pending' }] as const

  it('the newest top-level list wins', () => {
    const result = todosOf([todos(one), todos([{ content: 'b', status: 'completed' }])], 0)
    expect(result).toMatchObject({ kind: 'list', items: [{ content: 'b' }] })
  })

  it('ignores a nested subagent list', () => {
    const result = todosOf([todos(one), todos([{ content: 'n', status: 'pending' }], { parent: 'x' })], 0)
    expect(result).toMatchObject({ kind: 'list', items: [{ content: 'a' }] })
  })

  it('an empty list is still a list', () => {
    expect(todosOf([todos(one), todos([])], 0)).toMatchObject({ kind: 'list', items: [] })
  })

  it.each([
    [0, 'none'],
    [3, 'evicted'],
  ] as const)('no list with firstIndex %s is %s', (firstIndex, kind) => {
    expect(todosOf([call('Read')], firstIndex).kind).toBe(kind)
  })
})

describe('todosOf — task-item fold', () => {
  it('folds creates into a pending list', () => {
    const result = todosOf([taskCreate('t1', 'Do A'), taskCreate('t2', 'Do B')], 0)
    expect(result).toMatchObject({ kind: 'list', items: [{ content: 'Do A', status: 'pending' }, { content: 'Do B', status: 'pending' }] })
  })

  it('an update changes the status and subject', () => {
    const result = todosOf([taskCreate('t1', 'Do A'), taskUpdate('t1', 'Do A revised', 'completed')], 0)
    expect(result).toMatchObject({ kind: 'list', items: [{ content: 'Do A revised', status: 'completed' }] })
  })

  it('an update with null subject keeps existing content', () => {
    const result = todosOf([taskCreate('t1', 'Do A'), taskUpdate('t1', null, 'in_progress')], 0)
    expect(result).toMatchObject({ kind: 'list', items: [{ content: 'Do A', status: 'in_progress' }] })
  })

  it('a deleted task is absent from the list', () => {
    const result = todosOf([taskCreate('t1', 'Do A'), taskCreate('t2', 'Do B'), taskUpdate('t1', null, 'deleted')], 0)
    expect(result).toMatchObject({ kind: 'list', items: [{ content: 'Do B' }] })
    expect((result as { items: readonly unknown[] }).items).toHaveLength(1)
  })

  it('a create with null taskId (result pending) is skipped', () => {
    const noId = call('TaskCreate', { detail: { kind: 'task-item', op: 'create', taskId: null, subject: 'invisible', status: null } })
    const result = todosOf([noId, taskCreate('t1', 'visible')], 0)
    expect(result).toMatchObject({ kind: 'list', items: [{ content: 'visible' }] })
    expect((result as { items: readonly unknown[] }).items).toHaveLength(1)
  })

  it('task events take precedence over a TodoWrite in the same transcript', () => {
    const result = todosOf([todos([{ content: 'old', status: 'pending' }]), taskCreate('t1', 'new')], 0)
    expect(result).toMatchObject({ kind: 'list', items: [{ content: 'new' }] })
  })

  it('evicted when an update references a taskId not created in the window', () => {
    const result = todosOf([taskUpdate('t-orphan', null, 'completed')], 3)
    expect(result).toEqual({ kind: 'evicted' })
  })

  it('not evicted when all updates reference ids created in the window', () => {
    const result = todosOf([taskCreate('t1', 'Do A'), taskUpdate('t1', null, 'completed')], 3)
    expect(result.kind).toBe('list')
  })

  it('ignores a nested subagent task-item', () => {
    const result = todosOf([taskCreate('t1', 'outer'), taskCreate('t2', 'nested', { parent: 'x' })], 0)
    expect(result).toMatchObject({ kind: 'list', items: [{ content: 'outer' }] })
    expect((result as { items: readonly unknown[] }).items).toHaveLength(1)
  })
})

describe('todoCountOf', () => {
  it('counts done over total', () => {
    const list = todosOf([todos([{ content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress' }, { content: 'c', status: 'completed' }])], 0)
    expect(todoCountOf(list)).toEqual({ text: '2/3', tone: 'default' })
  })

  it('has no count without a list or with an empty one', () => {
    expect(todoCountOf({ kind: 'none' })).toBeNull()
    expect(todoCountOf({ kind: 'evicted' })).toBeNull()
    expect(todoCountOf({ kind: 'list', items: [], droppedCount: 0 })).toBeNull()
  })
})

describe('runningOf', () => {
  it('lists a running top-level subagent while working', () => {
    const rows = runningOf(snapshot(), [subagent({ running: true }), subagent({ running: true, parent: 'x' }), subagent()])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'subagent', description: 'Look around', subagentType: 'general' })
  })

  it('lists no subagent rows when the session is not working', () => {
    expect(runningOf(snapshot({ phase: 'ready' }), [subagent({ running: true })])).toEqual([])
  })

  it('shows a background subagent once, as its task', () => {
    const rows = runningOf(snapshot({ tasks: [task('t1', 'tu-1'), task('t2', null)] }), [subagent({ running: true, toolUseId: 'tu-1' })])
    expect(rows.map((row) => row.kind)).toEqual(['task', 'task'])
  })
})

describe('recentOf', () => {
  it('folds consecutive same-kind calls and splits on a different kind', () => {
    const rows = recentOf([call('Read'), call('Read'), bash('ls'), call('Read')])
    expect(rows.map((row) => [row.kind, row.count])).toEqual([
      ['read', 1],
      ['command', 1],
      ['read', 2],
    ])
  })

  it('sums edit totals over distinct files', () => {
    const rows = recentOf([
      call('Edit', { diff: { path: 'a.ts', additions: 3, deletions: 1 } }),
      call('Edit', { diff: { path: 'a.ts', additions: 2, deletions: 0 } }),
      call('Write', { diff: { path: 'b.ts', additions: 5, deletions: 0 } }),
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'edit', count: 3, files: 2, additions: 10, deletions: 1 })
  })

  it('counts failed commands', () => {
    const rows = recentOf([bash('a'), bash('b', { exitCode: 1 }), bash('c', { exitCode: 2 })])
    expect(rows[0]).toMatchObject({ kind: 'command', count: 3, failed: 2 })
  })

  it('skips TodoWrite, TaskCreate, TaskUpdate, running and nested calls', () => {
    const rows = recentOf([call('Read'), todos([]), taskCreate('t1', 'x'), taskUpdate('t1', null, 'completed'), call('Grep', { running: true }), call('Glob', { parent: 'x' })])
    expect(rows.map((row) => row.kind)).toEqual(['read'])
  })

  it('takes the newest member timestamp and caps at five rows', () => {
    const entries = ['Read', 'Grep', 'Bash', 'WebFetch', 'Task', 'Edit', 'Read'].map((name, index) => call(name, { at: index + 1 }))
    const rows = recentOf(entries)
    expect(rows).toHaveLength(5)
    expect(rows[0]?.at).toBe(entries[6]?.timestamp)
    expect(rows[0]?.kind).toBe('read')
  })
})
