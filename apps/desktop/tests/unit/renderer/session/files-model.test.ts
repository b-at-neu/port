import { describe, expect, it } from 'vitest'
import type { FileDiff } from '@/utils/sessions/transcript'
import type { SessionChanges } from '@/types/workspace'
import { filesViewOf } from '@/renderer/session/pane/files-model'

type Ok = Extract<SessionChanges, { readonly ok: true }>

function diff(path: string, additions: number, deletions: number): FileDiff {
  return { path, isNewFile: false, additions, deletions, hunks: [] }
}

function changes(overrides: Partial<Ok>): Ok {
  return { ok: true, base: null, files: [], untracked: [], binary: [], summary: [], truncated: false, readAt: '2026-01-01T00:00:00.000Z', ...overrides }
}

describe('filesViewOf', () => {
  it('sorts diff rows by path and sums their counts', () => {
    const view = filesViewOf(changes({ files: [diff('b.ts', 4, 0), diff('a.ts', 12, 3)] }))
    expect(view.rows.map((row) => row.path)).toEqual(['a.ts', 'b.ts'])
    expect([view.count, view.additions, view.deletions]).toEqual([2, 16, 3])
  })

  it('uses summary rows without a diff when truncated', () => {
    const view = filesViewOf(changes({ truncated: true, summary: [{ path: 'a.ts', additions: 5, deletions: 1 }] }))
    expect(view.rows).toEqual([{ path: 'a.ts', kind: 'summary', additions: 5, deletions: 1, diff: null }])
    expect(view.truncated).toBe(true)
  })

  it('counts untracked and binary files after the diffs, outside the line totals', () => {
    const view = filesViewOf(changes({ files: [diff('z.ts', 1, 1)], untracked: ['new.ts'], binary: ['img.png'] }))
    expect(view.rows.map((row) => row.kind)).toEqual(['diff', 'untracked', 'binary'])
    expect([view.count, view.additions, view.deletions]).toEqual([3, 1, 1])
  })

  it('has a zero count and no rows when nothing changed', () => {
    expect(filesViewOf(changes({}))).toMatchObject({ rows: [], count: 0, additions: 0, deletions: 0 })
  })
})
