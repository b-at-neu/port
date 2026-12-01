// planTick: epic-sibling stacking through the stackability rule.
import { describe, expect, it } from 'vitest'
import type { ReconciledItem } from '@/types/state'
import { createRefreshMemo, createUnknownStreaks } from '@/main/pipeline/tick/ledger'
import { planTick } from '@/main/pipeline/tick/plan'
import { reconciledItem as item, repositoryState } from '../../../../support/board-snapshot'
import { queuedAt, ticketAt } from '../../../../support/tickets'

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

const stackedOf = (report: ReturnType<typeof plan>) => report.actionable.map((a) => ({ number: a.number, stackedOn: a.stackedOn }))

describe('planTick — epic stacking', () => {
  it('a structured sibling stacks on an escalated base with an open pull request', () => {
    const report = plan([base(), pullRequest, sibling()])
    expect(stackedOf(report)).toEqual([{ number: 11, stackedOn: 10 }])
    expect(report.held).toEqual([])
  })

  it('an unchecked sibling stacks the same way', () => {
    const report = plan([base(), pullRequest, sibling({ claimedFiles: null })])
    expect(report.actionable.map((a) => ({ number: a.number, unchecked: a.unchecked, stackedOn: a.stackedOn }))).toEqual([{ number: 11, unchecked: true, stackedOn: 10 }])
  })

  it('stacking off does not stack, and the file gate holds the overlapping sibling', () => {
    const report = plan([base(), pullRequest, sibling()], false)
    expect(report.actionable).toEqual([])
    expect(report.held.map((h) => h.contention?.blockers)).toEqual([[10]])
  })

  it('an unread parent falls back to the file-overlap gate', () => {
    const report = plan([base(), pullRequest, sibling({ parent: { ok: false } })])
    expect(report.actionable).toEqual([])
    expect(report.held.map((h) => h.contention?.blockers)).toEqual([[10]])
  })
})
