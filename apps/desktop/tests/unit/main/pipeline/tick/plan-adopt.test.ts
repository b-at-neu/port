// Adoption in the planner: a finished stage is adopted instead of reset, dispatched again or escalated.
import { describe, expect, it } from 'vitest'
import type { ReconciledItem } from '@/types/state'
import { createRefreshMemo, createUnknownStreaks } from '@/main/pipeline/tick/ledger'
import { planTick } from '@/main/pipeline/tick/plan'
import type { Run } from '@/utils/pipeline/ticket'
import { reconciledItem as item, repositoryState } from '../../../../support/board-snapshot'
import { queuedAt, runOf, ticketAt } from '../../../../support/tickets'

const NOW = new Date('2026-01-01T01:00:00.000Z')

/** A review session that ended half an hour ago and never handed back. */
const STALLED_REVIEW = runOf({ stage: 'review', agent: 'review', item: { kind: 'pull-request', number: 779 }, startedAt: '2026-01-01T00:20:00.000Z', endedAt: '2026-01-01T00:30:00.000Z' })

function plan(items: readonly ReconciledItem[], runs: readonly Run[] = [], stageLiveness: { readonly live: readonly string[]; readonly interrupted: readonly string[] } | null = { live: [], interrupted: [] }) {
  return planTick({
    repository: repositoryState(items, {}, NOW.toISOString()),
    runsOf: () => runs,
    unknownStreaks: createUnknownStreaks(),
    nextDecisionAt: new Date('2026-01-01T01:01:00.000Z'),
    now: () => NOW,
    reviewCycleCap: 5,
    startedTasks: [],
    refreshMemo: createRefreshMemo(),
    checkDispositions: {},
    holdSessionRequired: false,
    stageLiveness,
  })
}

describe('planTick — a stage that finished while the app was away', () => {
  const reviewing = (overrides: Partial<ReconciledItem> = {}) =>
    item({
      number: 779,
      kind: 'pull-request',
      ticket: ticketAt('review', { kind: 'running', runId: 'run-1' }, { ticket: 749, pr: { number: 779, approvedAt: null }, history: [{ at: '2026-01-01T00:30:00.000Z', action: 'claim', actor: null, to: { stage: 'review', status: 'running' }, legacy: null }] }),
      headRefOid: '6a95c2c',
      reviews: [{ body: '## Code Review — Cycle 2 · approved\n0 open', submittedAt: '2026-01-01T00:59:00.000Z', commitOid: '6a95c2c' }],
      mergeable: 'MERGEABLE',
      ...overrides,
    })

  it('adopts the approving review and issues no liveness reset, even for a confirmed stall', () => {
    const report = plan([reviewing()], [STALLED_REVIEW])
    const kinds = report.observations.map((o) => o.kind)
    expect(kinds).toContain('adopt')
    expect(kinds).not.toContain('liveness-reset')
    expect(report.observations.find((o) => o.kind === 'adopt')).toMatchObject({ number: 779, agent: 'review', handback: { token: 'approved' } })
  })

  it('still resets a stalled claim that has no evidence of finished work', () => {
    const bare = reviewing({ reviews: [] })
    const readAt = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString()
    const at = (minutes: number) => planTick({ repository: repositoryState([bare], { freshness: { github: { at: readAt(minutes) }, itemStates: { unavailable: 'x' }, sessions: { at: readAt(minutes) }, worktrees: { at: readAt(minutes) }, denials: { at: readAt(minutes) } } }, readAt(minutes)), runsOf: () => [STALLED_REVIEW], unknownStreaks: createUnknownStreaks(), nextDecisionAt: NOW, now: () => NOW, reviewCycleCap: 5, startedTasks: [], refreshMemo: createRefreshMemo(), checkDispositions: {}, holdSessionRequired: false, stageLiveness: { live: [], interrupted: [] } })
    expect(at(1).observations.map((o) => o.kind)).toEqual(['liveness-reset'])
  })

  it('a settling session is a live one, so its claim is matched and nothing is adopted or reset', () => {
    const report = plan([reviewing()], [], { live: ['review #779'], interrupted: [] })
    expect(report.claims).toEqual([{ number: 779, kind: 'pull-request', stage: 'review', class: 'matched', retryable: false }])
    expect(report.observations).toEqual([])
  })
})

describe('planTick — a review queued by an operator override', () => {
  const overridden = (oid: string) =>
    item({
      number: 93,
      kind: 'pull-request',
      ticket: ticketAt('review', queuedAt(), { ticket: 25, pr: { number: 93, approvedAt: null }, history: [{ at: '2026-01-01T00:30:00.000Z', action: 'override', actor: 'op', to: { stage: 'review', status: 'queued' }, legacy: null }] }),
      headRefOid: '4f1b201',
      reviews: [{ body: '## Code Review — Cycle 3 · approved\n0 open', submittedAt: '2026-01-01T00:20:00.000Z', commitOid: oid }],
      mergeable: 'MERGEABLE',
    })

  it('adopts the approval on the current head and dispatches nothing', () => {
    const report = plan([overridden('4f1b201')])
    expect(report.observations.filter((o) => o.kind === 'adopt')).toEqual([{ kind: 'adopt', number: 93, itemKind: 'pull-request', agent: 'review', stage: 'review', handback: { token: 'approved', arg: null }, evidence: 'held-verdict' }])
    expect(report.actionable).toEqual([])
  })

  it('dispatches one review when the newest approval is on an older commit', () => {
    const report = plan([overridden('older')])
    expect(report.observations.filter((o) => o.kind === 'adopt')).toEqual([])
    expect(report.actionable.map((a) => ({ number: a.number, stage: a.stage }))).toEqual([{ number: 93, stage: 'review' }])
  })
})

describe('planTick — impl on an issue whose pull request is already open', () => {
  const planApproved = (overrides: Partial<ReconciledItem> = {}) => item({ number: 749, ticket: ticketAt('implement', queuedAt(), { ticket: 749 }), ...overrides })

  it('adopts one open pull request on the issue’s own branch and dispatches no impl', () => {
    const report = plan([planApproved({ closingPullRequests: [{ number: 780, state: 'OPEN', headRefName: '749-the-thing' }] })])
    expect(report.actionable).toEqual([])
    expect(report.observations).toEqual([{ kind: 'adopt', number: 749, itemKind: 'issue', agent: 'impl', stage: 'implement', handback: { token: 'pr-opened', arg: '#780' }, evidence: 'pr' }])
  })

  it('dispatches when there are two open pull requests', () => {
    const report = plan([planApproved({ closingPullRequests: [{ number: 780, state: 'OPEN', headRefName: '749-a' }, { number: 781, state: 'OPEN', headRefName: '749-b' }] })])
    expect(report.actionable).toHaveLength(1)
    expect(report.observations).toEqual([])
  })

  it('dispatches when the closing pull requests were never read', () => {
    const report = plan([planApproved({ closingPullRequests: null })])
    expect(report.actionable).toHaveLength(1)
    expect(report.observations).toEqual([])
  })

  it('dispatches when the only pull request is on a foreign branch', () => {
    const report = plan([planApproved({ closingPullRequests: [{ number: 780, state: 'OPEN', headRefName: 'someone-elses-work' }] })])
    expect(report.actionable).toHaveLength(1)
  })
})
