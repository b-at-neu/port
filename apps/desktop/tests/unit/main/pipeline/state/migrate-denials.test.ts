import { describe, expect, it } from 'vitest'
import { dropRunDenials } from '@/main/pipeline/state/migrate-denials'

const DENIAL = { id: 'd1', toolName: 'Bash', inputSummary: 'x', rule: 'r', at: '2026-11-23T12:00:00.000Z' }
const file = (tickets: unknown) => ({ version: 3, dispatch: {}, repositories: { 'repo-a': { seededAt: 'then', tickets } } })

describe('dropRunDenials', () => {
  it.each<[string, unknown, unknown]>([
    [
      'a file whose runs hold denials',
      file({ '1': { ticket: 1, runs: [{ id: 'a', denials: [DENIAL] }, { id: 'b', denials: [] }] } }),
      { version: 4, dispatch: {}, repositories: { 'repo-a': { seededAt: 'then', tickets: { '1': { ticket: 1, runs: [{ id: 'a' }, { id: 'b' }] } } } } },
    ],
    ['runs without denials', file({ '1': { ticket: 1, runs: [{ id: 'a' }] } }), { ...file({ '1': { ticket: 1, runs: [{ id: 'a' }] } }), version: 4 }],
    ['an empty ticket list', file({}), { ...file({}), version: 4 }],
    ['a non-object ticket, left as it is', file({ '1': 'junk' }), { ...file({ '1': 'junk' }), version: 4 }],
    ['a non-array runs, left as it is', file({ '1': { ticket: 1, runs: 'junk' } }), { ...file({ '1': { ticket: 1, runs: 'junk' } }), version: 4 }],
  ])('%s', (_name, raw, expected) => {
    expect(dropRunDenials(raw)).toEqual(expected)
  })

  it('returns a value that is not an object untouched', () => {
    expect(dropRunDenials(null)).toBeNull()
    expect(dropRunDenials('{')).toBe('{')
  })
})
