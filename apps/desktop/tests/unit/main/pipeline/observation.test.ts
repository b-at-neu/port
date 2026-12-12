import { describe, expect, it } from 'vitest'
import { observationWrite, snapshotTrails } from '@/main/pipeline/observation'
import type { WriteObservation } from '@/types/dispatch'
import { reconciledItem } from '../../../support/board-snapshot'

const conflict: WriteObservation = { kind: 'refresh', number: 7, itemKind: 'pull-request', from: 'review', headRefOid: 'sha1', count: 1, cause: 'conflict' }

describe('observationWrite — Rebase required', () => {
  it.each([
    { name: "the pull request's own base", baseRefName: 'feat-a', named: 'feat-a' },
    { name: 'the integration branch when the base is unread', baseRefName: null, named: 'dev' },
  ])('names $name', ({ baseRefName, named }) => {
    const plan = observationWrite(conflict, reconciledItem({ kind: 'pull-request', number: 7, baseRefName }), 'dev')
    expect(plan.comment).toContain(`Conflicts with \`${named}\` at \`sha1\``)
  })
})

describe('snapshotTrails', () => {
  const row = (at: string, actor: string | null) => ({ at, actor })

  it.each([
    { name: 'an operator row after the snapshot', history: [row('2026-01-01T00:00:10Z', 'op')], snapshotAt: '2026-01-01T00:00:05Z', expected: true },
    { name: 'an operator row before the snapshot', history: [row('2026-01-01T00:00:01Z', 'op')], snapshotAt: '2026-01-01T00:00:05Z', expected: false },
    { name: 'a machine row after the snapshot', history: [row('2026-01-01T00:00:10Z', null)], snapshotAt: '2026-01-01T00:00:05Z', expected: false },
    { name: 'no snapshot time', history: [row('2026-01-01T00:00:10Z', 'op')], snapshotAt: null, expected: false },
  ])('$name → $expected', ({ history, snapshotAt, expected }) => {
    expect(snapshotTrails({ history }, snapshotAt)).toBe(expected)
  })
})
