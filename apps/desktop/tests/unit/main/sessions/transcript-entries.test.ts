import { describe, expect, it } from 'vitest'
import { createDeriver } from '@/main/sessions/transcript-entries'

const timestamp = '2026-01-01T00:00:00Z'

function assistant(uuid: string, content: readonly unknown[]): unknown {
  return { uuid, timestamp, message: { role: 'assistant', content } }
}

function user(uuid: string, content: readonly unknown[]): unknown {
  return { uuid, timestamp, message: { role: 'user', content } }
}

const thinking = (text: string) => ({ type: 'thinking', thinking: text })
const read = (id: string) => ({ type: 'tool_use', id, name: 'Read', input: { file_path: `/${id}` } })
const result = (id: string) => ({ type: 'tool_result', tool_use_id: id, content: 'ok' })

const taskCreate = (id: string, subject: string) => ({ type: 'tool_use', id, name: 'TaskCreate', input: { subject } })
const taskUpdate = (id: string, taskId: string, status: string) => ({ type: 'tool_use', id, name: 'TaskUpdate', input: { taskId, status } })

// toolUseResult must be a top-level field on the outer record, not inside the content block.
function taskCreateResultRecord(id: string, taskId: string): unknown {
  return {
    uuid: 'u-result',
    timestamp,
    toolUseResult: { task: { id: taskId, subject: 'subject' } },
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
  }
}

describe('headlineFor — TaskCreate / TaskUpdate', () => {
  it('TaskCreate headline is the subject', () => {
    const { appended } = createDeriver().push([assistant('a', [taskCreate('tc1', 'Fix the bug')])])
    const entry = appended[0]
    expect(entry?.type === 'tool-call' ? entry.headline : null).toBe('Fix the bug')
  })

  it('TaskUpdate headline falls back to the tool name when no subject', () => {
    const { appended } = createDeriver().push([assistant('a', [taskUpdate('tu1', 't1', 'completed')])])
    const entry = appended[0]
    expect(entry?.type === 'tool-call' ? entry.headline : null).toBe('TaskUpdate')
  })
})

describe('toolDetailFor — TaskCreate / TaskUpdate', () => {
  it('TaskCreate derives task-item with create op; taskId comes from the result', () => {
    const deriver = createDeriver()
    const { appended } = deriver.push([assistant('a', [taskCreate('tc1', 'Build feature')])])
    // Before result arrives, taskId is null
    const pending = appended[0]
    expect(pending?.type === 'tool-call' ? pending.detail : null).toMatchObject({ kind: 'task-item', op: 'create', taskId: null })
    const { patched } = deriver.push([taskCreateResultRecord('tc1', 'task-42')])
    const entry = patched[0]?.entry
    expect(entry?.detail).toMatchObject({ kind: 'task-item', op: 'create', taskId: 'task-42', subject: 'Build feature', status: null })
  })

  it('TaskUpdate derives task-item with update op', () => {
    const { appended } = createDeriver().push([assistant('a', [taskUpdate('tu1', 'task-42', 'in_progress')])])
    const entry = appended[0]
    expect(entry?.type === 'tool-call' ? entry.detail : null).toMatchObject({ kind: 'task-item', op: 'update', taskId: 'task-42', status: 'in_progress' })
  })
})

describe('createDeriver thinking blocks', () => {
  const cases: readonly { readonly name: string; readonly records: readonly unknown[]; readonly types: readonly string[]; readonly text?: string }[] = [
    { name: 'an empty thinking block emits nothing', records: [assistant('a', [thinking('')])], types: [] },
    { name: 'a whitespace-only thinking block emits nothing', records: [assistant('a', [thinking('  \n\t ')])], types: [] },
    { name: 'a thinking block with text emits one entry', records: [assistant('a', [thinking('hmm')])], types: ['thinking'], text: 'hmm' },
    { name: 'a blank thinking block beside text keeps only the text', records: [assistant('a', [thinking(''), { type: 'text', text: 'done' }])], types: ['assistant-text'], text: 'done' },
  ]

  it.each(cases)('$name', ({ records, types, text }) => {
    const { appended } = createDeriver().push(records)
    expect(appended.map((entry) => entry.type)).toEqual(types)
    if (text !== undefined) {
      const entry = appended[0]
      expect(entry !== undefined && 'text' in entry ? entry.text.text : null).toBe(text)
    }
  })

  it('skipping a blank thinking block does not shift tool-call patch indices', () => {
    const deriver = createDeriver()
    const first = deriver.push([assistant('a1', [read('a')]), assistant('a2', [thinking('')]), assistant('a3', [read('b')])])
    expect(first.appended.map((entry) => entry.type)).toEqual(['tool-call', 'tool-call'])
    const second = deriver.push([user('u1', [result('a')]), user('u2', [result('b')])])
    expect(second.patched.map((patch) => patch.index)).toEqual([0, 1])
  })
})
