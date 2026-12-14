import { describe, expect, it } from 'vitest'
import { gateSplit } from '../../../bin/artifacts.mjs'

const failures = [
  { kind: 'commit', detail: '#1 commit: bad subject' },
  { kind: 'review', detail: '#1 review: too many reviews' },
  { kind: 'labels', detail: '#1 labels: two states' },
]

describe('audit gate split', () => {
  it('blocks on a fixable commit failure under --gate', () => {
    expect(gateSplit(failures, true).blocking.map((f: { kind: string }) => f.kind)).toEqual(['commit'])
  })

  it('warns on review and labels under --gate', () => {
    expect(gateSplit(failures, true).warnings.map((f: { kind: string }) => f.kind)).toEqual(['review', 'labels'])
  })

  it('blocks on every failure without --gate', () => {
    const split = gateSplit(failures, false)
    expect(split.blocking).toHaveLength(3)
    expect(split.warnings).toHaveLength(0)
  })
})
