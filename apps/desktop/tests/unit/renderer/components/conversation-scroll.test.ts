import { describe, expect, it } from 'vitest'
import { scrollSignature } from '@/renderer/components/conversation-model'
import type { LiveBlock } from '@/types/hosting'

const live = (text: string): LiveBlock => ({ blockId: 'b1', kind: 'text', text, omittedChars: 0 })

describe('scrollSignature', () => {
  it('is stable for equal inputs', () => {
    expect(scrollSignature(3, live('abc'), 'p1')).toBe(scrollSignature(3, live('abc'), 'p1'))
    expect(scrollSignature(3, null, null)).toBe(scrollSignature(3, null, null))
  })

  it.each([
    ['a tail key appearing', scrollSignature(3, null, null), scrollSignature(3, null, 'p1')],
    ['the tail key changing', scrollSignature(3, null, 'p1'), scrollSignature(3, null, 'p2')],
    ['a new entry', scrollSignature(3, null, 'p1'), scrollSignature(4, null, 'p1')],
    ['live text growing', scrollSignature(3, live('abc'), null), scrollSignature(3, live('abcd'), null)],
  ])('differs on %s', (_name, before, after) => {
    expect(before).not.toBe(after)
  })
})
