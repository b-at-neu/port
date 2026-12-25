// planTick: epic-sibling hold-and-recommend through the stackability rule.
import { describe, expect, it } from 'vitest'
import type { ReconciledItem } from '@/types/state'
import { createRefreshMemo, createUnknownStreaks } from '@/main/pipeline/tick/ledger'
import { planTick } from '@/main/pipeline/tick/plan'
import { reconciledItem as item, repositoryState } from '../../../../support/board-snapshot'
import { queuedAt, ticketAt, ticketOf } from '../../../../support/tickets'

const NOW = new Date('2026-01-01T01:00:00.000Z')
const EPIC = 1
const NO_BLOCKERS = { ok: true, open: [], shown: 0, total: 0 } as const

function plan(items: readonly ReconciledItem[], stacking = true) {
  const repository = repositoryState(items, { concurrency: { sharedFiles: [], overlapThreshold: 1, stacking } }, NOW.toISOString())
  return planTick({ repository, unknownStreaks: createUnknownStreaks(), nextDecisionAt: new Date('2026-01-01T01:01:00.000Z'), now: () => NOW, reviewCycleCap: 5, startedTasks: [], refreshMemo: createRefreshMemo(), checkDispositions: {}, holdSessionRequired: true })
}

const pullRequest = item({ kind: 'pull-request', number: 900, state: 'OPEN', ticket: null })

const base = (overrides: Partial<ReconciledItem> = {}) =>
  item({ number: 10, ticket: ticketAt('review', { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, { ticket: 10 }), claimedFiles: ['a.ts'], parent: { ok: true, number: EPIC }, blockers: NO_BLOCKERS, ...overrides })

const sibling = (overrides: Partial<ReconciledItem> = {}) =>
  item({
    number: 11,
    ticket: ticketAt('implement', queuedAt(), { ticket: 11 }),
    claimedFiles: ['a.ts'],
    parent: { ok: true, number: EPIC },
    blockers: { ok: true, open: [{ number: 10, title: 'base', url: '', state: 'OPEN' }], shown: 1, total: 1 },
    ...overrides,
  })

describe('planTick — epic stacking', () => {
  it('a structured sibling with an open base PR is held with reason stackable', () => {
    const report = plan([base(), pullRequest, sibling()])
    expect(report.actionable).toEqual([])
    expect(report.held.map((h) => ({ number: h.number, reason: h.reason, base: h.recommend?.base }))).toEqual([{ number: 11, reason: 'stackable', base: 10 }])
  })

  it('an unchecked sibling is held the same way', () => {
    const report = plan([base(), pullRequest, sibling({ claimedFiles: null })])
    expect(report.actionable).toEqual([])
    expect(report.held.map((h) => ({ number: h.number, reason: h.reason, base: h.recommend?.base }))).toEqual([{ number: 11, reason: 'stackable', base: 10 }])
  })

  it('stacking off does not recommend, and the file gate holds the overlapping sibling', () => {
    const report = plan([base(), pullRequest, sibling()], false)
    expect(report.actionable).toEqual([])
    expect(report.held.map((h) => ({ reason: h.reason, contention: h.contention?.blockers }))).toEqual([{ reason: 'contended', contention: [10] }])
  })

  it('an unread parent falls back to the file-overlap gate', () => {
    const report = plan([base(), pullRequest, sibling({ parent: { ok: false } })])
    expect(report.actionable).toEqual([])
    expect(report.held.map((h) => ({ reason: h.reason, contention: h.contention?.blockers }))).toEqual([{ reason: 'contended', contention: [10] }])
  })

  it('when the epic base is already taken, the sibling falls through to the file gate and dispatches when paths do not overlap', () => {
    // alreadyStacked is in the occupied set with stackedOn: 10, so the epic base is taken.
    // sibling uses paths that do not overlap any occupant, so the file gate dispatches it.
    const alreadyStacked = item({
      number: 12,
      ticket: ticketOf({ ticket: 12, stage: 'review', status: queuedAt(), pr: { number: 901, approvedAt: null }, stackedOn: 10 }),
      claimedFiles: ['c.ts'],
    })
    const siblingNoOverlap = sibling({ claimedFiles: ['d.ts'] })
    const pr901 = item({ kind: 'pull-request', number: 901, state: 'OPEN', ticket: null })
    const report = plan([base(), pullRequest, pr901, alreadyStacked, siblingNoOverlap])
    expect(report.actionable.some((a) => a.number === 11 && a.stackedOn === null)).toBe(true)
    expect(report.held.some((h) => h.number === 11)).toBe(false)
  })
})
