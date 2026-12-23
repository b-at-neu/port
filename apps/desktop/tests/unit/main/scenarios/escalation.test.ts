// A pull request reaching the review cycle cap: held, escalated, granted one more cycle, and dispatched again.
import { describe, expect, it } from 'vitest'
import { applyMove } from '@/main/pipeline/moves'
import { createRefreshMemo, createUnknownStreaks } from '@/main/pipeline/tick/ledger'
import { planTick } from '@/main/pipeline/tick/plan'
import type { ReconciledItem } from '@/types/state'
import { decisionsFor, escalationOf } from '@/utils/actions/decide'
import { changesRequestedBody, gateClearedBody } from '@/utils/actions/bodies'
import type { Ticket } from '@/utils/pipeline/ticket'
import { ticketViewOf } from '@/utils/pipeline/stages'
import { reconciledItem, repositoryState } from '../../../support/board-snapshot'
import { queuedAt, ticketAt } from '../../../support/tickets'

const NOW = new Date('2026-01-01T01:00:00.000Z')
const CAP = 5

function pullRequest(ticket: Ticket, overrides: Partial<ReconciledItem> = {}): ReconciledItem {
  return reconciledItem({ number: 900, kind: 'pull-request', ticket, headRefOid: 'sha1', mergeable: 'MERGEABLE', reviews: [], comments: [], reviewCycleCount: CAP, ...overrides })
}

function planOver(item: ReconciledItem) {
  return planTick({
    repository: repositoryState([item], {}, NOW.toISOString()),
    unknownStreaks: createUnknownStreaks(),
    nextDecisionAt: new Date('2026-01-01T01:01:00.000Z'),
    now: () => NOW,
    reviewCycleCap: CAP,
    startedTasks: [],
    refreshMemo: createRefreshMemo(),
    checkDispositions: {},
    holdSessionRequired: false,
  })
}

const decisionsOver = (item: ReconciledItem) => decisionsFor({ view: item.ticket === null ? null : ticketViewOf(item.ticket), item, viewer: 'op', reviewCycleCap: CAP, liveStage: false })

describe('a pull request at the review cycle cap', () => {
  const revise = (): ReconciledItem => pullRequest(ticketAt('revise', queuedAt('changes-requested'), { reviewCycles: CAP }))

  it('holds a queued revision on the cap and offers the operator a grant', () => {
    const item = revise()
    const report = planOver(item)
    expect(report.actionable).toEqual([])
    expect(report.held).toMatchObject([{ number: 900, stage: 'revise', reason: 'cycle-cap', escalation: { kind: 'cycle-cap', count: CAP, cap: CAP } }])
    expect(decisionsOver(item).grant).toMatchObject({ available: true })
  })

  it('makes the revision actionable once the operator grants one more cycle', () => {
    const grant = { body: gateClearedBody('revision', 'op', { cycleGrant: true }) ?? '', createdAt: '2026-01-01T00:30:00Z' }
    const item = pullRequest(ticketAt('revise', queuedAt('changes-requested'), { reviewCycles: CAP }), { comments: [grant] })
    const report = planOver(item)
    expect(report.held).toEqual([])
    expect(report.actionable).toMatchObject([{ number: 900, stage: 'revise', cycle: { count: CAP, cap: CAP + 1 } }])
  })

  it('never holds a refresh on the cap — a rebase is not a review cycle', () => {
    const report = planOver(pullRequest(ticketAt('refresh', queuedAt('new'), { reviewCycles: CAP })))
    expect(report.held).toEqual([])
    expect(report.actionable).toMatchObject([{ number: 900, stage: 'refresh', cycle: null }])
  })

  it('moves an operator-refreshed review at the cap to a refresh, not a held escalation', () => {
    const ticket = ticketAt('review', queuedAt(), { reviewCycles: CAP })
    expect(applyMove(ticket, { kind: 'refresh' }, NOW.toISOString())).toMatchObject({ stage: 'refresh', status: { kind: 'queued' } })
  })

  it('waits on the operator once escalated, and no longer offers a grant', () => {
    const next = applyMove(ticketAt('revise', queuedAt('changes-requested'), { reviewCycles: CAP }), { kind: 'escalate', detail: 'cycle-cap' }, NOW.toISOString())
    expect(next).toMatchObject({ stage: 'revise', status: { kind: 'waiting-on-you', gate: 'escalation', detail: 'cycle-cap' } })
    const escalated = pullRequest(ticketAt('revise', { kind: 'waiting-on-you', gate: 'escalation', detail: 'cycle-cap' }, { reviewCycles: CAP }))
    expect(planOver(escalated).actionable).toEqual([])
    expect(decisionsOver(escalated).grant).toEqual({ available: false, reason: 'not-applicable' })
  })
})

describe('Request changes on an approved pull request', () => {
  const approved = (reviewCycleCount: number): ReconciledItem => pullRequest(ticketAt('merge', { kind: 'waiting-on-you', gate: 'merge', detail: 'approved' }, { reviewCycles: reviewCycleCount }), { reviewCycleCount })

  it('stays available under the cap without a grant', () => {
    expect(decisionsOver(approved(CAP - 1)).revise).toMatchObject({ available: true, context: { cyclesUsed: CAP - 1, cap: CAP, grantsCycle: false } })
  })

  it('stays available at and over the cap, carrying its own grant', () => {
    expect(decisionsOver(approved(CAP)).revise).toMatchObject({ available: true, context: { cyclesUsed: CAP, cap: CAP, grantsCycle: true } })
    expect(decisionsOver(approved(CAP + 1)).revise).toMatchObject({ available: true, context: { grantsCycle: true } })
  })
})

describe('the ways out of an escalated pull request', () => {
  const escalated = (cause: string | null, sha = 'sha1'): ReconciledItem => {
    const marker = cause === null ? '' : `\n<!-- port:escalation ${cause} ${sha} -->`
    return pullRequest(ticketAt('revise', { kind: 'waiting-on-you', gate: 'escalation', detail: cause ?? 'x' }, { reviewCycles: 1 }), {
      reviewCycleCount: 1,
      comments: [{ body: `## Pipeline Escalation\n\nThe Vercel deployment is red.${marker}`, createdAt: '2026-01-01T00:12:00Z' }],
    })
  }
  const contextOf = (item: ReconciledItem) => {
    const unblock = decisionsOver(item).unblock
    if (!unblock.available || !('routes' in unblock.context)) throw new Error('unreachable')
    return unblock.context
  }

  it('offers refresh, review and revision for a check-unfixable escalation, and a sha-cap one', () => {
    expect(contextOf(escalated('check-unfixable')).routes).toEqual(['refresh', 'review', 'revision'])
    expect(contextOf(escalated('sha-cap')).routes).toEqual(['refresh', 'review', 'revision'])
    expect(contextOf(escalated(null)).routes).toEqual(['refresh', 'review', 'revision'])
  })

  it('offers no second refresh after a stuck one', () => {
    expect(contextOf(escalated('refresh-stuck')).routes).toEqual(['review', 'revision'])
  })

  it('warns about revision only for an unfixable check on the current head', () => {
    expect(contextOf(escalated('check-unfixable')).revisionWarning).toBe(true)
    expect(contextOf(escalated('check-unfixable', 'older')).revisionWarning).toBe(false)
    expect(contextOf(escalated('sha-cap')).revisionWarning).toBe(false)
  })

  it('moves an escalated pull request to a queued refresh', () => {
    const ticket = ticketAt('revise', { kind: 'waiting-on-you', gate: 'escalation', detail: 'check-unfixable' })
    expect(applyMove(ticket, { kind: 'unblock', route: 'refresh' }, NOW.toISOString())).toMatchObject({ stage: 'refresh', status: { kind: 'queued' } })
  })

  it('reads the head the marker names', () => {
    expect(escalationOf(escalated('check-unfixable').comments)).toMatchObject({ cause: 'check-unfixable', sha: 'sha1' })
  })

  it('writes a note and a review grant bodies that name what they followed', () => {
    expect(changesRequestedBody('sha1', 'op', ' fix it ', 'escalation')).toBe('## Changes requested\nRequested by @op on `sha1`, after escalation:\n\nfix it')
    expect(gateClearedBody('review', 'op', { reviewGrant: true })).toContain('### Review grant')
  })
})

describe('a pull request over the cap after a verdictless review', () => {
  const review = (cycle: number, verdict: string, submittedAt: string) => ({ body: `## Code Review — Cycle ${String(cycle)} · ${verdict}`, submittedAt, commitOid: 'sha1' })
  const reviews = [
    review(1, 'needs revision', '2026-01-01T00:01:00Z'),
    review(2, 'needs revision', '2026-01-01T00:02:00Z'),
    review(3, 'needs revision', '2026-01-01T00:03:00Z'),
    review(4, 'approved', '2026-01-01T00:04:00Z'),
    review(5, 'approved', '2026-01-01T00:05:00Z'),
    review(6, 'blocked — checks pending', '2026-01-01T00:06:00Z'),
  ]
  const grant = { body: gateClearedBody('revision', 'op', { cycleGrant: true }) ?? '', createdAt: '2026-01-01T00:13:00Z' }
  const queued = (overrides: Partial<ReconciledItem>) => pullRequest(ticketAt('revise', queuedAt('changes-requested'), { reviewCycles: 6 }), { reviews, reviewCycleCount: 6, ...overrides })

  it('holds without a grant and offers one', () => {
    const item = queued({})
    expect(planOver(item).held).toMatchObject([{ reason: 'cycle-cap' }])
    expect(decisionsOver(item).grant).toMatchObject({ available: true })
  })

  it('dispatches the revision after a grant and keeps it actionable on the next tick', () => {
    const item = queued({ comments: [grant] })
    expect(planOver(item).actionable).toMatchObject([{ stage: 'revise', cycle: { count: 6, cap: 7 } }])
    expect(planOver(item).actionable).toMatchObject([{ stage: 'revise', cycle: { count: 6, cap: 7 } }])
  })

  it('holds again once a cycle is spent after the grant', () => {
    const spent = review(7, 'needs revision', '2026-01-01T00:20:00Z')
    const item = queued({ comments: [grant], reviews: [...reviews, spent], reviewCycleCount: 7 })
    expect(planOver(item).held).toMatchObject([{ reason: 'cycle-cap' }])
  })

  it('reports the cap as used on the escalation, so a revision unblock carries the grant', () => {
    const escalated = pullRequest(ticketAt('review', { kind: 'waiting-on-you', gate: 'escalation', detail: 'checks-pending' }, { reviewCycles: 6 }), { reviews, reviewCycleCount: 6, comments: [{ body: '## Pipeline Escalation\n\nx', createdAt: '2026-01-01T00:12:00Z' }] })
    expect(decisionsOver(escalated).unblock).toMatchObject({ available: true, context: { cyclesUsed: 6, cap: 5 } })
  })
})
