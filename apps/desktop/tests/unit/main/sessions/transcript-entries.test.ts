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
