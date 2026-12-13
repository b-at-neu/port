import { describe, expect, it } from 'vitest'
import { editablePrompts } from '@/renderer/components/conversation-model'
import type { TranscriptEntry } from '@/utils/sessions/transcript'

const timestamp = '2026-01-01T00:00:00Z'

function user(uuid: string, text: string, options: { readonly parent?: string; readonly omitted?: number } = {}): TranscriptEntry {
  return { type: 'user-text', uuid, timestamp, text: { text, omittedChars: options.omitted ?? 0 }, ...(options.parent === undefined ? {} : { parentToolUseId: options.parent }) }
}

describe('editablePrompts', () => {
  it.each([
    ['a plain prompt', [user('u1', 'hello')], 1],
    ['a stage prompt', [user('u1', 'Plan stage for issue #12.')], 0],
    ['a flow prompt', [user('u1', 'Draft it.\n\n<port-flow-instructions label="Release notes">\nbody\n</port-flow-instructions>')], 0],
    ['a truncated prompt', [user('u1', 'hello', { omitted: 5 })], 0],
    ['a subagent prompt', [user('u1', 'hello', { parent: 'tool-1' })], 0],
  ] as const)('%s', (_name, entries, count) => {
    expect(editablePrompts(entries).size).toBe(count)
  })

  it('keeps only the first entry of a text and image message, flagged with attachments', () => {
    const text = user('u1', 'look')
    const editable = editablePrompts([text, user('u1', '[Image]')])
    expect([...editable.keys()]).toEqual([text])
    expect(editable.get(text)).toEqual({ withAttachments: true })
  })
})
