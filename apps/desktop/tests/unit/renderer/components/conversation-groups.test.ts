import { describe, expect, it } from 'vitest'
import { groupEntries } from '@/renderer/components/conversation-model'
import { GROUP_GAP_MS, groupMemberLabels, groupToolCalls, rowMarks } from '@/renderer/components/conversation-groups'
import type { ConversationItem } from '@/types/components'
import type { TranscriptEntry } from '@/utils/sessions/transcript'

const payload = { text: '', omittedChars: 0 }
const START = Date.parse('2026-01-01T00:00:00Z')

interface CallOptions {
  readonly parent?: string
  readonly error?: boolean
  readonly pending?: boolean
  readonly exitCode?: number
  readonly diff?: boolean
}

function call(uuid: string, name: string, atSeconds: number, headline = uuid, options: CallOptions = {}): TranscriptEntry {
  const timestamp = new Date(START + atSeconds * 1000).toISOString()
  return {
    type: 'tool-call',
    uuid,
    timestamp,
    name,
    headline,
    input: payload,
    result: options.pending === true ? null : { isError: options.error === true, payload },
    diff: options.diff === true ? { path: headline, isNewFile: false, additions: 1, deletions: 0, hunks: [] } : null,
    toolUseId: `${uuid}-tool`,
    ...(options.parent === undefined ? {} : { parentToolUseId: options.parent }),
    ...(name === 'Bash' ? { detail: { kind: 'bash' as const, command: headline, exitCode: options.exitCode ?? 0, interrupted: false } } : {}),
  }
}

function note(type: 'thinking' | 'assistant-text', uuid: string, atSeconds: number): TranscriptEntry {
  return { type, uuid, timestamp: new Date(START + atSeconds * 1000).toISOString(), text: payload }
}

function shape(items: readonly ConversationItem[]): readonly string[] {
  return items.map((item) => (item.kind === 'entry' ? item.node.entry.uuid : `${item.groupKind}[${item.nodes.map((node) => node.entry.uuid).join(',')}]`))
}

function grouped(entries: readonly TranscriptEntry[]): readonly string[] {
  return shape(groupToolCalls(groupEntries(entries)))
}

describe('groupToolCalls', () => {
  const gap = GROUP_GAP_MS / 1000
  const cases: readonly { readonly name: string; readonly entries: readonly TranscriptEntry[]; readonly expected: readonly string[] }[] = [
    { name: 'reads within the gap group', entries: [call('a', 'Read', 0), call('b', 'Read', gap)], expected: ['read[a,b]'] },
    { name: 'a gap over the limit splits', entries: [call('a', 'Read', 0), call('b', 'Read', gap + 1)], expected: ['a', 'b'] },
    { name: 'grep and glob share search', entries: [call('a', 'Grep', 0), call('b', 'Glob', 1)], expected: ['search[a,b]'] },
    { name: 'a different kind closes the run', entries: [call('a', 'Read', 0), call('b', 'Grep', 1), call('c', 'Grep', 2)], expected: ['a', 'search[b,c]'] },
    { name: 'edits never group', entries: [call('a', 'Edit', 0, 'f', { diff: true }), call('b', 'Write', 1, 'g', { diff: true })], expected: ['a', 'b'] },
    {
      name: 'a failed command stays single and splits its neighbours',
      entries: [call('a', 'Bash', 0), call('b', 'Bash', 1), call('c', 'Bash', 2, 'c', { error: true, exitCode: 1 }), call('d', 'Bash', 3), call('e', 'Bash', 4)],
      expected: ['command[a,b]', 'c', 'command[d,e]'],
    },
    { name: 'a non-zero exit without an error flag stays single', entries: [call('a', 'Bash', 0), call('b', 'Bash', 1, 'b', { exitCode: 2 })], expected: ['a', 'b'] },
    { name: 'a running call stays single', entries: [call('a', 'Read', 0), call('b', 'Read', 1), call('c', 'Read', 2, 'c', { pending: true })], expected: ['read[a,b]', 'c'] },
    { name: 'thinking between members is absorbed', entries: [call('a', 'Read', 0), note('thinking', 't', 1), call('b', 'Read', 2)], expected: ['read[a,t,b]'] },
    { name: 'trailing thinking stays outside the group', entries: [call('a', 'Read', 0), call('b', 'Read', 1), note('thinking', 't', 2)], expected: ['read[a,b]', 't'] },
    { name: 'assistant text closes a run', entries: [call('a', 'Read', 0), note('assistant-text', 'x', 1), call('b', 'Read', 2)], expected: ['a', 'x', 'b'] },
    { name: 'a single groupable call stays an entry', entries: [call('a', 'Read', 0)], expected: ['a'] },
    { name: 'unknown tools group only by identical name', entries: [call('a', 'mcp__x', 0), call('b', 'mcp__y', 1), call('c', 'mcp__y', 2)], expected: ['a', 'tool:mcp__y[b,c]'] },
    { name: 'an unparseable timestamp closes the run', entries: [call('a', 'Read', 0), { ...call('b', 'Read', 1), timestamp: 'never' }], expected: ['a', 'b'] },
  ]

  it.each(cases)('$name', ({ entries, expected }) => {
    expect(grouped(entries)).toEqual(expected)
  })

  it('groups subagent children inside their row, not at the top level', () => {
    const task = call('task', 'Task', 0, 'task', { pending: true })
    const items = groupToolCalls(groupEntries([task, call('a', 'Read', 1, 'a', { parent: 'task-tool' }), call('b', 'Read', 2, 'b', { parent: 'task-tool' })]))
    expect(shape(items)).toEqual(['task'])
    const first = items[0]
    expect(first?.kind === 'entry' ? shape(groupToolCalls(first.node.children)) : []).toEqual(['read[a,b]'])
  })

  it('keeps the first member uuid as the group key when a later call joins', () => {
    const two = groupToolCalls(groupEntries([call('a', 'Read', 0), call('b', 'Read', 1)]))
    const three = groupToolCalls(groupEntries([call('a', 'Read', 0), call('b', 'Read', 1), call('c', 'Read', 2)]))
    expect(two[0]?.kind === 'tool-group' ? two[0].key : null).toBe('a')
    expect(three[0]?.kind === 'tool-group' ? three[0].key : null).toBe('a')
  })

  it('TaskCreate and TaskUpdate are never grouped', () => {
    expect(grouped([call('a', 'TaskCreate', 0), call('b', 'TaskCreate', 1)])).toEqual(['a', 'b'])
    expect(grouped([call('a', 'TaskUpdate', 0), call('b', 'TaskUpdate', 1)])).toEqual(['a', 'b'])
  })
})

describe('rowMarks', () => {
  const entries = [call('a', 'Edit', 0, 'f', { diff: true }), call('b', 'Edit', 1, 'g', { diff: true }), call('c', 'Bash', 2, 'c', { pending: true })]

  it('marks the last unanswered call only while working', () => {
    expect(rowMarks(entries, true, null).runningUuid).toBe('c')
    expect(rowMarks(entries, false, null).runningUuid).toBeNull()
  })

  it('marks the newest edit', () => {
    expect(rowMarks(entries, true, null).newestEditUuid).toBe('b')
  })

  it('passes the focus uuid through', () => {
    expect(rowMarks(entries, false, 'a').focusUuid).toBe('a')
  })
})

describe('groupMemberLabels', () => {
  function readGroup(paths: readonly string[]) {
    const items = groupToolCalls(groupEntries(paths.map((path, i) => call(`r${String(i)}`, 'Read', i, path))))
    const item = items[0]
    if (item?.kind !== 'tool-group') throw new Error('expected a group')
    return groupMemberLabels(item)
  }

  it('uses the basename unless two paths collide', () => {
    expect(readGroup(['a/board/sort.ts', 'a/phase-model.ts', 'a/sessions/sort.ts', 'a/x.ts'])).toEqual({ shown: ['board/sort.ts', 'phase-model.ts'], rest: 2 })
  })

  it('counts the rest beyond the first two', () => {
    expect(readGroup(['a.ts', 'b.ts', 'c.ts'])).toEqual({ shown: ['a.ts', 'b.ts'], rest: 1 })
  })
})
