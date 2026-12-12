import { describe, expect, it } from 'vitest'
import { isFlowTag } from '@/main/sessions/hosting/persist'

describe('isFlowTag', () => {
  it('accepts a complete tag', () => {
    expect(isFlowTag({ name: 'scope', label: 'Scope', subject: 'Add search' })).toBe(true)
  })

  it.each([
    ['null', null],
    ['a string', 'scope'],
    ['a missing subject', { name: 'scope', label: 'Scope' }],
    ['a non-string label', { name: 'scope', label: 1, subject: 's' }],
  ])('rejects %s', (_name, value) => {
    expect(isFlowTag(value)).toBe(false)
  })

  it('survives a JSON round trip', () => {
    const tag = { name: 'analyze', label: 'Analyze', subject: 'Slow startup' }
    expect(isFlowTag(JSON.parse(JSON.stringify(tag)))).toBe(true)
  })
})
