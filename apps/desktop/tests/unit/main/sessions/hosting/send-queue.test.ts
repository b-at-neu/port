import { describe, expect, it } from 'vitest'
import { createSendQueue } from '@/main/sessions/hosting/send-queue'
import type { ComposerAttachment } from '@/utils/hosting/attachments'

const AT = '2026-01-01T00:00:00.000Z'
const NOTE: ComposerAttachment = { kind: 'text', name: 'note.txt', text: 'hello' }

describe('send queue', () => {
  it('lists held sends oldest first without attachment bytes', () => {
    const queue = createSendQueue()
    queue.hold('one', [], AT)
    queue.hold('two', [NOTE], AT)

    expect(queue.current().map((send) => [send.text, send.attachmentNames])).toEqual([
      ['one', []],
      ['two', ['note.txt']],
    ])
  })

  it.each([
    ['cancel', (queue: ReturnType<typeof createSendQueue>, id: string) => queue.cancel(id)],
    ['edit', (queue: ReturnType<typeof createSendQueue>, id: string) => queue.edit(id, 'changed')],
  ])('%s answers false for an unknown id and leaves the queue alone', (_name, act) => {
    const queue = createSendQueue()
    queue.hold('one', [], AT)

    expect(act(queue, 'missing')).toBe(false)
    expect(queue.current().map((send) => send.text)).toEqual(['one'])
  })

  it('cancel removes only the named send', () => {
    const queue = createSendQueue()
    const one = queue.hold('one', [], AT)
    queue.hold('two', [], AT)

    expect(queue.cancel(one.id)).toBe(true)
    expect(queue.current().map((send) => send.text)).toEqual(['two'])
  })

  it('edit rewrites the text and keeps the attachments', () => {
    const queue = createSendQueue()
    const held = queue.hold('one', [NOTE], AT)

    expect(queue.edit(held.id, 'changed')).toBe(true)
    expect(queue.shift()).toEqual({ text: 'changed', attachments: [NOTE] })
  })

  it('shift takes the head with its attachments, and an edit after it is refused', () => {
    const queue = createSendQueue()
    const one = queue.hold('one', [NOTE], AT)
    queue.hold('two', [], AT)

    expect(queue.shift()).toEqual({ text: 'one', attachments: [NOTE] })
    expect(queue.edit(one.id, 'late')).toBe(false)
    expect(queue.size()).toBe(1)
  })

  it('shift on an empty queue is null, and clear empties it', () => {
    const queue = createSendQueue()
    expect(queue.shift()).toBeNull()

    queue.hold('one', [], AT)
    queue.clear()
    expect(queue.size()).toBe(0)
  })
})
