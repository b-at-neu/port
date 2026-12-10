import { describe, expect, it } from 'vitest'
import { classifyOwnership } from '@/main/repos/ownership'

const SINCE = '2026-01-01T00:00:00.000Z'

describe('classifyOwnership', () => {
  it.each([
    ['app', { kind: 'app', since: SINCE }],
    ['terminal', { kind: 'terminal', since: SINCE }],
  ])('reads owner %s', (owner, expected) => {
    expect(classifyOwnership({ repo: 'a/b', owner, since: SINCE }, 'a/b')).toEqual(expected)
  })

  it('reads another repository\'s record as absent', () => {
    expect(classifyOwnership({ repo: 'x/y', owner: 'terminal', since: SINCE }, 'a/b')).toEqual({ kind: 'absent' })
  })

  it.each([
    ['an unknown owner', { repo: 'a/b', owner: 'someone', since: SINCE }],
    ['a missing since', { repo: 'a/b', owner: 'terminal' }],
    ['a non-object', 'text'],
  ])('reads %s as unreadable', (_name, raw) => {
    expect(classifyOwnership(raw, 'a/b').kind).toBe('unreadable')
  })
})
