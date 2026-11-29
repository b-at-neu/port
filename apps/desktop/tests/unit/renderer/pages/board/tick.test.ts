// Pure functions only — this workspace's vitest config has no DOM. Copy strings are not pinned; the
// tests assert which sources reach an item's detail lines.
import { describe, expect, it } from 'vitest'
import type { RepoId } from '@/utils/repos'
import type { TickHeld, TickReport } from '@/types/tick'
import { heldDetailCopy } from '@/renderer/pipeline/copy'
import { heldEntriesFor } from '@/renderer/pipeline/project'
import { itemDetailLines } from '@/renderer/pages/board/tick'

const NOW = new Date('2026-01-01T00:00:00.000Z')

function report(overrides: Partial<TickReport> = {}): TickReport {
  return { repoId: 'repo-a' as RepoId, displayName: 'o/a', blind: null, actionable: [], held: [], claims: [], nextTickAt: NOW.toISOString(), observations: [], autoApprovals: [], labelRepairs: [], ...overrides }
}

const held = (number: number, reason: TickHeld['reason'] = 'unowned'): TickHeld => ({ number, kind: 'issue', stage: 'plan', reason, contention: null, escalation: null })

describe('itemDetailLines', () => {
  it('narrows every source to one item number', () => {
    const rep = report({ held: [held(1), held(2)], claims: [{ number: 1, kind: 'issue', stage: 'implement', class: 'no-record', retryable: false }] })
    expect(itemDetailLines(rep, 1, 'none')).toHaveLength(2)
    expect(itemDetailLines(rep, 2, 'none')).toHaveLength(1)
  })

  it('is empty for a blind repository', () => {
    expect(itemDetailLines(report({ blind: { reason: 'viewer-unknown' } }), 1, 'none')).toEqual([])
  })

  it('prints the same held lines the card tag carries', () => {
    const rep = report({ held: [held(1), held(1, 'other-operator')] })
    const tagLines = heldEntriesFor(rep, 1, 'issue').map((entry) => heldDetailCopy(entry, 'app'))
    expect(itemDetailLines(rep, 1, 'app')).toEqual(tagLines)
  })
})
