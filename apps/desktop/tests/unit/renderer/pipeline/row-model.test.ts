import { describe, expect, it } from 'vitest'
import { heldBadgeOf, phaseLabelFor, phaseToneFor } from '@/renderer/pipeline/row-model'
import type { BoardItemRow, RowHeld } from '@/types/board'
import { NEEDS_YOU_PHASE_LABEL, REFRESHING_PHASE_LABEL, WAITING_PHASE_LABEL } from '@/renderer/pipeline/copy'
import { columnOf, STAGE_COLUMN, STAGE_TABLE, stageRowOf } from '@/utils/pipeline/stages'
import type { TickHeld } from '@/types/tick'
import type { DispatchOwner } from '@/types/dispatch'
import type { Stage } from '@/utils/pipeline/ticket'

type RowStatus = { kind: 'queued'; reason: 'new' } | { kind: 'held' }

function rowAt(stage: Stage, live: boolean, status: RowStatus = { kind: 'queued', reason: 'new' }, held: RowHeld | null = null): BoardItemRow {
  return {
    item: { status: 'waiting' },
    displayStatus: { status: 'waiting' },
    autoApproving: false,
    stack: null,
    view: { stage, status },
    liveStage: live ? { agent: 'revise' } : null,
    held,
  } as unknown as BoardItemRow
}

function tickHeld(reason: TickHeld['reason'], overrides: Partial<TickHeld> = {}): TickHeld {
  return { number: 1, kind: 'issue', stage: 'implement', reason, contention: null, recommend: null, escalation: null, ...overrides }
}

function rh(reason: TickHeld['reason'], owner: DispatchOwner = 'none', overrides: Partial<TickHeld> = {}): RowHeld {
  return { entries: [tickHeld(reason, overrides)], owner }
}

describe('heldBadgeOf', () => {
  it('returns null for null or empty held', () => {
    expect(heldBadgeOf(null)).toBeNull()
    expect(heldBadgeOf({ entries: [], owner: 'none' })).toBeNull()
  })

  describe('stage category', () => {
    it.each([
      ['unowned', rh('unowned')],
      ['other-operator', rh('other-operator')],
      ['session-required', rh('session-required')],
    ] as const)('%s → stage category, no label override, detail present', (_reason, held) => {
      const badge = heldBadgeOf(held)
      expect(badge?.category).toBe('stage')
      expect(badge?.label).toBeNull()
      expect(badge?.tone).toBeNull()
      expect(badge?.detail).not.toBeNull()
    })
  })

  describe('waiting category', () => {
    it.each([
      ['check-hold pending', rh('check-hold', 'none', { escalation: { kind: 'check-hold', checks: ['ci'], state: 'pending', escalateAt: null } })],
      ['check-hold red', rh('check-hold', 'none', { escalation: { kind: 'check-hold', checks: ['ci'], state: 'red', escalateAt: null } })],
      ['integration-red', rh('integration-red')],
      ['mergeability-unknown', rh('mergeability-unknown')],
      ['contended (with contention)', rh('contended', 'none', { contention: { blocker: 9, blockers: [9], blockerStage: 'plan', depth: 1, paths: ['a.ts'] } })],
    ] as const)('%s → waiting category with detail', (_desc, held) => {
      const badge = heldBadgeOf(held)
      expect(badge?.category).toBe('waiting')
      expect(badge?.label).toBe(WAITING_PHASE_LABEL)
      expect(badge?.tone).toBeNull()
      expect(badge?.detail).not.toBeNull()
    })

    it('contended (null contention) → waiting category, no detail', () => {
      const badge = heldBadgeOf(rh('contended'))
      expect(badge?.category).toBe('waiting')
      expect(badge?.label).toBe(WAITING_PHASE_LABEL)
      expect(badge?.tone).toBeNull()
      expect(badge?.detail).toBeNull()
    })

    it.each([
      ['conflicting (not by app)', rh('conflicting', 'none')],
      ['integration-green (not by app)', rh('integration-green', 'none')],
    ] as const)('%s → waiting category, no detail', (_desc, held) => {
      const badge = heldBadgeOf(held)
      expect(badge?.category).toBe('waiting')
      expect(badge?.label).toBe(WAITING_PHASE_LABEL)
      expect(badge?.tone).toBeNull()
      expect(badge?.detail).toBeNull()
    })
  })

  describe('refreshing category', () => {
    it.each([
      ['conflicting (app)', rh('conflicting', 'app')],
      ['integration-green (app)', rh('integration-green', 'app')],
    ] as const)('%s → refreshing category, refresh palette filled, no detail', (_desc, held) => {
      const badge = heldBadgeOf(held)
      expect(badge?.category).toBe('refreshing')
      expect(badge?.label).toBe(REFRESHING_PHASE_LABEL)
      expect(badge?.tone?.palette).toBe('refresh')
      expect(badge?.tone?.fill).toBe('active')
      expect(badge?.detail).toBeNull()
    })
  })

  describe('needs-you category', () => {
    it.each([
      ['cycle-cap', rh('cycle-cap')],
      ['zero-diff', rh('zero-diff')],
    ] as const)('%s → needs-you category, needs-you palette filled, detail present', (_desc, held) => {
      const badge = heldBadgeOf(held)
      expect(badge?.category).toBe('needs-you')
      expect(badge?.label).toBe(NEEDS_YOU_PHASE_LABEL)
      expect(badge?.tone?.palette).toBe('needs-you')
      expect(badge?.tone?.fill).toBe('active')
      expect(badge?.detail).not.toBeNull()
    })
  })

  it('a record-held row (no tick holds) reads "Held" and rings in the stage palette', () => {
    const row = rowAt('implement', false, { kind: 'held' })
    expect(phaseLabelFor(row)).toBe('Held')
    expect(phaseToneFor(row).fill).toBe('queued')
    expect(phaseToneFor(row).palette).toBe('implement')
  })

  it('a tick-held waiting row returns WAITING_PHASE_LABEL from phaseLabelFor', () => {
    const contention = { blocker: 9, blockers: [9], blockerStage: 'plan', depth: 1, paths: ['a.ts'] }
    const row = rowAt('implement', false, undefined, rh('contended', 'none', { contention }))
    expect(phaseLabelFor(row)).toBe(WAITING_PHASE_LABEL)
  })

  it('a tick-held refreshing row overrides phaseToneFor to refresh palette filled', () => {
    const row = rowAt('implement', false, undefined, rh('conflicting', 'app'))
    expect(phaseLabelFor(row)).toBe(REFRESHING_PHASE_LABEL)
    expect(phaseToneFor(row)).toEqual({ palette: 'refresh', fill: 'active', pulse: false })
  })
})

describe('phaseLabelFor', () => {
  it.each([
    ['a dispatched refresh', 'refresh', true, STAGE_TABLE.refresh.running.name],
    ['a dispatched revise', 'revise', true, STAGE_TABLE.revise.running.name],
    ['a queued refresh', 'refresh', false, STAGE_TABLE.refresh.queued.name],
    ['a queued revise', 'revise', false, STAGE_TABLE.revise.queued.name],
  ] as const)('%s', (_name, stage, live, expected) => {
    expect(phaseLabelFor(rowAt(stage, live))).toBe(expected)
  })

  it('a live revise session under a review ticket reads the review stage in text, colour and column', () => {
    const row = rowAt('review', true)
    expect(phaseLabelFor(row)).toBe(stageRowOf(row.view).name)
    expect(phaseToneFor(row).palette).toBe(stageRowOf(row.view).palette)
    expect(columnOf(row.view)).toBe(STAGE_COLUMN.review)
  })
})
