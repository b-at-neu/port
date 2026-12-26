import { describe, expect, it } from 'vitest'
import { accepts, actionOf, applyEvent, eventWrites, handbackRefusal, itemKindFor, ticketEventOf, type TableContext } from '@/main/pipeline/transitions'
import { HANDBACK_TOKENS, pullRequestNumberOf } from '@/utils/stage/handback-tokens'
import { stageOfMode, type StageEvent, type StageMode, type StateEvent, type TicketEvent } from '@/types/stage-labels'
import type { Stage, StagePlanFile, Status, Ticket } from '@/utils/pipeline/ticket'
import { NOW, REPO, ticketOf } from '../../../support/tickets'

const LATER = '2026-11-24T00:00:00.000Z'
const CTX: TableContext = { at: LATER, actor: null, repo: REPO, ref: { kind: 'issue', number: 843 } }

const queued = (reason: 'new' | 'changes-requested' | 'retry' = 'new'): Status => ({ kind: 'queued', reason, since: NOW })
const running: Status = { kind: 'running', runId: null }
const waiting = (gate: 'plan-approval' | 'merge' | 'escalation'): Status => ({ kind: 'waiting-on-you', gate, detail: '' })
const pr = (approvedAt: string | null = null): Pick<Ticket, 'pr'> => ({ pr: { number: 9, approvedAt } })
const at = (stage: Stage, status: Status, extra: Partial<Ticket> = {}): Ticket => ticketOf({ stage, status, ...extra })

const handback = (stage: Stage, token: string, arg: string | null = null, prNumber: number | null = null): StateEvent => ({ kind: 'handback', stage, token, arg, pr: prNumber, via: 'session' })

function ok(ticket: Ticket | null, event: TicketEvent) {
  const result = applyEvent(ticket, event, CTX)
  if (!result.ok) throw new Error(`refused: ${result.reason}`)
  return result
}

const refusal = (ticket: Ticket | null, event: TicketEvent) => {
  const result = applyEvent(ticket, event, CTX)
  return result.ok ? 'applied' : result.reason
}

describe('claim, rollback and error-reset', () => {
  it.each([
    ['plan', queued('new')],
    ['plan', queued('changes-requested')],
    ['implement', queued('new')],
    ['review', queued('new')],
    ['revise', queued('changes-requested')],
    ['refresh', queued('new')],
    ['implement', queued('retry')],
  ] as const)('claims a queued %s ticket', (stage, status) => {
    expect(ok(at(stage, status), { kind: 'claim', stage }).ticket).toMatchObject({ stage, status: { kind: 'running' }, rev: 1 })
  })

  it('an implement claim carrying stackedOn sets it, a claim without the field keeps it, and a review claim leaves it alone', () => {
    expect(ok(at('implement', queued()), { kind: 'claim', stage: 'implement', stackedOn: 52 }).ticket.stackedOn).toBe(52)
    expect(ok(at('implement', queued(), { stackedOn: 52 }), { kind: 'claim', stage: 'implement', stackedOn: null }).ticket.stackedOn).toBeNull()
    expect(ok(at('implement', queued('retry'), { stackedOn: 52 }), { kind: 'claim', stage: 'implement' }).ticket.stackedOn).toBe(52)
    expect(ok(at('review', queued(), { stackedOn: 52 }), { kind: 'claim', stage: 'review', stackedOn: 60 }).ticket.stackedOn).toBe(52)
  })

  it.each(['rollback', 'error-reset'] as const)('%s returns a running ticket to a retry, and an implementation block too', (kind) => {
    expect(ok(at('review', running), { kind, stage: 'review' }).ticket.status).toEqual({ kind: 'queued', reason: 'retry', since: LATER })
    expect(ok(at('implement', { kind: 'blocked', on: [], reason: '' }), { kind, stage: 'implement' }).ticket.status).toMatchObject({ kind: 'queued', reason: 'retry' })
  })

  it.each([
    ['a claim of a running ticket', at('implement', running), { kind: 'claim', stage: 'implement' }],
    ['a claim at another stage', at('implement', queued()), { kind: 'claim', stage: 'review' }],
    ['a claim of a ticket on a human', at('plan', waiting('plan-approval')), { kind: 'claim', stage: 'plan' }],
    ['a rollback of a queued ticket', at('review', queued()), { kind: 'rollback', stage: 'review' }],
    ['a rollback of a blocked review', at('review', { kind: 'blocked', on: [], reason: '' }), { kind: 'rollback', stage: 'review' }],
    ['an error reset at another stage', at('review', running), { kind: 'error-reset', stage: 'revise' }],
    ['any event on a missing ticket', null, { kind: 'claim', stage: 'plan' }],
  ] as const)('refuses %s as moved', (_name, ticket, event) => {
    expect(refusal(ticket, event)).toBe('moved')
  })
})

describe('plan presented and reopened', () => {
  const presented: StateEvent = { kind: 'plan-presented' }
  const reopened: StateEvent = { kind: 'plan-reopened' }

  it('moves a running plan to plan approval, and back on keep editing', () => {
    const waitingTicket = ok(at('plan', running), presented).ticket
    expect(waitingTicket.status).toMatchObject({ kind: 'waiting-on-you', gate: 'plan-approval' })
    expect(ok(waitingTicket, reopened).ticket.status).toEqual(running)
  })

  it('treats a repeat as no change', () => {
    expect(ok(at('plan', waiting('plan-approval')), presented).ticket.status).toMatchObject({ kind: 'waiting-on-you' })
    expect(ok(at('plan', running), reopened).ticket.status).toEqual(running)
  })

  it.each([
    ['presented at implement', at('implement', running), presented],
    ['reopened at implement', at('implement', running), reopened],
    ['presented on a missing ticket', null, presented],
    ['presented while queued', at('plan', queued()), presented],
  ] as const)('refuses %s as moved', (_name, ticket, event) => {
    expect(refusal(ticket, event)).toBe('moved')
  })
})

describe('the switch to the plan model', () => {
  const agent = handback('plan', 'needs-stronger-model', 'needs a migration')
  const operator: StateEvent = { kind: 'plan-replanned', reason: 'too big', actor: 'op' }
  const switched = { by: 'agent' as const, reason: 'earlier', at: NOW }

  it.each([
    ['the agent hand-back', at('plan', running), agent, { by: 'agent', reason: 'needs a migration', at: LATER }, null],
    ['the operator replan', at('plan', waiting('plan-approval')), operator, { by: 'operator', reason: 'too big', at: LATER }, 'op'],
  ] as const)('%s queues the plan again and records why', (_name, ticket, event, replan, actor) => {
    const next = ok(ticket, event).ticket

    expect(next).toMatchObject({ stage: 'plan', status: { kind: 'queued', reason: 'new' }, replan })
    expect(next.history.at(-1)).toMatchObject({ reason: replan.reason, actor })
  })

  it.each([
    ['a second agent switch', at('plan', running, { replan: switched }), agent],
    ['a second operator switch', at('plan', waiting('plan-approval'), { replan: switched }), operator],
    ['an operator replan of a plan still being written', at('plan', running), operator],
    ['an operator replan at implement', at('implement', running), operator],
    ['an agent switch with no reason', at('plan', running), handback('plan', 'needs-stronger-model')],
  ] as const)('refuses %s as moved', (_name, ticket, event) => {
    expect(refusal(ticket, event)).toBe('moved')
  })
})

describe('blocked and the next turn', () => {
  it('moves an implementation to blocked, and back on the next turn', () => {
    const blocked = ok(at('implement', running), { kind: 'blocked', stage: 'implement' }).ticket
    expect(blocked.status).toEqual({ kind: 'blocked', on: [], reason: '' })
    expect(ok(blocked, { kind: 'resumed-turn', stage: 'implement' }).ticket.status).toEqual(running)
  })

  it.each([
    ['blocked from a queued ticket', at('implement', queued()), { kind: 'blocked', stage: 'implement' }],
    ['the next turn once the human cleared the block', at('implement', running), { kind: 'resumed-turn', stage: 'implement' }],
    ['the next turn of another stage', at('review', { kind: 'blocked', on: [], reason: '' }), { kind: 'resumed-turn', stage: 'implement' }],
  ] as const)('refuses %s', (_name, ticket, event) => {
    expect(refusal(ticket, event)).toBe('moved')
  })
})

describe('hand-backs', () => {
  const HANDBACKS = [
    ['plan-written', at('plan', running), handback('plan', 'plan-written'), { stage: 'plan', kind: 'waiting-on-you', gate: 'plan-approval' }],
    ['pr-opened', at('implement', running), handback('implement', 'pr-opened', '#9', 9), { stage: 'review', kind: 'queued', prNumber: 9 }],
    ['approved', at('review', running, pr()), handback('review', 'approved'), { stage: 'merge', kind: 'waiting-on-you', gate: 'merge', approvedAt: LATER }],
    ['needs-revision', at('review', running, pr()), handback('review', 'needs-revision'), { stage: 'revise', kind: 'queued', reason: 'changes-requested' }],
    ['checks-pending', at('review', running, pr()), handback('review', 'checks-pending'), { stage: 'review', kind: 'waiting-on-you', gate: 'escalation' }],
    ['rebase-required', at('review', running, pr()), handback('review', 'rebase-required'), { stage: 'refresh', kind: 'queued', reason: 'new' }],
    ['head-moved', at('review', running, pr()), handback('review', 'head-moved'), { stage: 'review', kind: 'queued', reason: 'new' }],
    ['revised', at('revise', running, pr()), handback('revise', 'revised'), { stage: 'review', kind: 'queued', reason: 'new' }],
    ['revise escalated', at('revise', running, pr()), handback('revise', 'escalated'), { stage: 'revise', kind: 'waiting-on-you', gate: 'escalation' }],
    ['refreshed clean, unapproved', at('refresh', running, pr()), handback('refresh', 'refreshed', 'clean'), { stage: 'review', kind: 'queued', reason: 'new' }],
    ['refreshed clean, approved', at('refresh', running, pr(NOW)), handback('refresh', 'refreshed', 'clean'), { stage: 'merge', kind: 'waiting-on-you', gate: 'merge', approvedAt: NOW }],
    ['refreshed resolved, approved', at('refresh', running, pr(NOW)), handback('refresh', 'refreshed', 'resolved'), { stage: 'review', kind: 'queued', reason: 'new', approvedAt: null }],
    ['refresh escalated, approved', at('refresh', running, pr(NOW)), handback('refresh', 'escalated'), { stage: 'refresh', kind: 'waiting-on-you', gate: 'escalation', approvedAt: null }],
  ] as const

  it.each(HANDBACKS)('%s', (_name, ticket, event, expected) => {
    const { ticket: next } = ok(ticket, event)
    expect(next).toMatchObject({ stage: expected.stage, status: { kind: expected.kind }, rev: 1 })
    if (next.status.kind === 'queued' && 'reason' in expected) expect(next.status.reason).toBe(expected.reason)
    if (next.status.kind === 'waiting-on-you' && 'gate' in expected) expect(next.status.gate).toBe(expected.gate)
    if ('approvedAt' in expected) expect(next.pr?.approvedAt).toBe(expected.approvedAt)
    if ('prNumber' in expected) expect(next.pr).toEqual({ number: 9, approvedAt: null })
  })

  it('settles a ticket a liveness reset already put back in the queue', () => {
    expect(ok(at('review', queued('retry'), pr()), handback('review', 'approved')).ticket).toMatchObject({ stage: 'merge', status: { kind: 'waiting-on-you' } })
    expect(ok(at('plan', queued('retry')), handback('plan', 'plan-written')).ticket.status).toMatchObject({ kind: 'waiting-on-you' })
  })

  it('settles an adopted approval on an override-queued review, and a plain queued one is still refused for a session', () => {
    const adopt = { ...handback('review', 'approved'), via: 'adopt' } as StateEvent
    expect(ok(at('review', queued('new'), pr()), adopt).ticket).toMatchObject({ stage: 'merge', status: { kind: 'waiting-on-you', gate: 'merge' }, pr: { approvedAt: LATER } })
    expect(ok(at('review', queued('changes-requested'), pr()), adopt).ticket.stage).toBe('merge')
  })

  it.each([
    ['a ticket on a human', at('review', waiting('escalation'), pr())],
    ['another stage', at('revise', queued('new'), pr())],
  ] as const)('refuses an adopted approval for %s', (_name, ticket) => {
    expect(refusal(ticket, { ...handback('review', 'approved'), via: 'adopt' } as StateEvent)).toBe('moved')
  })

  it('opens a pull request from a blocked issue, and from one queued behind an already open pull request', () => {
    const statuses: Status[] = [{ kind: 'blocked', on: [], reason: '' }, queued('new')]
    for (const status of statuses) {
      expect(ok(at('implement', status), handback('implement', 'pr-opened', '9', 9)).ticket.stage).toBe('review')
    }
  })

  it('leaves a head-moved hand-back on a ticket the reset already queued for review unchanged', () => {
    const reset = at('review', queued('retry'), pr())
    expect(ok(reset, handback('review', 'head-moved'))).toMatchObject({ changed: false, ticket: reset })
  })

  it.each([
    ['a ticket on a human', at('review', waiting('escalation'), pr()), handback('review', 'approved')],
    ['another stage', at('revise', running, pr()), handback('review', 'approved')],
    ['a queued ticket that was never claimed', at('review', queued('new'), pr()), handback('review', 'approved')],
    ['a freshly queued plan', at('plan', queued('new')), handback('plan', 'plan-written')],
  ] as const)('are moved for %s', (_name, ticket, event) => {
    expect(refusal(ticket, event)).toBe('moved')
  })

  it.each([
    ['a token outside the stage', at('plan', running), handback('plan', 'approved')],
    ['a pr-opened with no pull request', at('implement', running), handback('implement', 'pr-opened')],
    ['a refresh with neither clean nor resolved', at('refresh', running, pr()), handback('refresh', 'refreshed', 'dirty')],
  ] as const)('refuse %s as unknown', (_name, ticket, event) => {
    expect(refusal(ticket, event)).toBe('unknown-handback')
  })
})

describe('merged', () => {
  it('marks any ticket done, once', () => {
    const done = ok(at('review', running, pr()), { kind: 'merged' })
    expect(done.ticket).toMatchObject({ stage: 'merge', status: { kind: 'done', at: LATER } })
    expect(ok(done.ticket, { kind: 'merged' })).toMatchObject({ changed: false })
  })
})

describe('stack bookkeeping', () => {
  it('stack-base sets the oid without a history row, and the same oid changes nothing', () => {
    const ticket = at('review', queued(), { stackedOn: 1, ...pr() })
    const set = ok(ticket, { kind: 'stack-base', oid: 'tip' })
    expect(set).toMatchObject({ changed: true, ticket: { stackBaseOid: 'tip', rev: ticket.rev + 1, history: ticket.history } })
    expect(ok(set.ticket, { kind: 'stack-base', oid: 'tip' })).toMatchObject({ changed: false })
  })

  it('restacked sets stackedOn, writes a row and leaves the stage alone', () => {
    const ticket = at('review', queued(), { stackedOn: 1, ...pr() })
    const moved = ok(ticket, { kind: 'restacked', stackedOn: null })
    expect(moved.ticket).toMatchObject({ stackedOn: null, stage: 'review', status: queued() })
    expect(moved.ticket.history).toHaveLength(1)
    expect(ok(moved.ticket, { kind: 'restacked', stackedOn: null })).toMatchObject({ changed: false })
  })

  it('restacked with a dropOid sets both fields once, and the same values change nothing', () => {
    const ticket = at('review', queued(), { stackedOn: 2, ...pr() })
    const moved = ok(ticket, { kind: 'restacked', stackedOn: 1, dropOid: 'mid-tip' })
    expect(moved.ticket).toMatchObject({ stackedOn: 1, stackDropOid: 'mid-tip' })
    expect(moved.ticket.history).toHaveLength(1)
    expect(ok(moved.ticket, { kind: 'restacked', stackedOn: 1, dropOid: 'mid-tip' })).toMatchObject({ changed: false })
  })

  it('restacked to null turns the recorded stack base into the drop oid, once', () => {
    const ticket = at('review', queued(), { stackedOn: 1, stackBaseOid: 'tip', ...pr() })
    const moved = ok(ticket, { kind: 'restacked', stackedOn: null })
    expect(moved.ticket).toMatchObject({ stackedOn: null, stackBaseOid: null, stackDropOid: 'tip' })
    expect(ok(moved.ticket, { kind: 'restacked', stackedOn: null })).toMatchObject({ changed: false })
  })

  it('restacked to null prefers an explicit dropOid over the recorded stack base', () => {
    const ticket = at('review', queued(), { stackedOn: 1, stackBaseOid: 'tip', ...pr() })
    expect(ok(ticket, { kind: 'restacked', stackedOn: null, dropOid: 'mid-tip' }).ticket).toMatchObject({ stackBaseOid: null, stackDropOid: 'mid-tip' })
  })

  it('restacked to another base leaves the recorded stack base alone', () => {
    const ticket = at('review', queued(), { stackedOn: 2, stackBaseOid: 'tip', ...pr() })
    expect(ok(ticket, { kind: 'restacked', stackedOn: 1 }).ticket).toMatchObject({ stackedOn: 1, stackBaseOid: 'tip' })
  })

  it('a refresh clears the pending drop when it lands and keeps it when it escalates', () => {
    const pending = { stackedOn: 1, stackBaseOid: 'tip', stackDropOid: 'mid-tip', ...pr() }
    expect(ok(at('refresh', running, pending), handback('refresh', 'refreshed', 'clean')).ticket.stackDropOid).toBeNull()
    expect(ok(at('refresh', running, pending), handback('refresh', 'refreshed', 'resolved')).ticket.stackDropOid).toBeNull()
    expect(ok(at('refresh', running, pending), handback('refresh', 'escalated')).ticket.stackDropOid).toBe('mid-tip')
  })

  it('a clean refresh clears the recorded oid only once the ticket is no longer stacked', () => {
    const refreshed = handback('refresh', 'refreshed', 'clean')
    expect(ok(at('refresh', running, { stackedOn: null, stackBaseOid: 'tip', ...pr() }), refreshed).ticket.stackBaseOid).toBeNull()
    expect(ok(at('refresh', running, { stackedOn: 1, stackBaseOid: 'tip', ...pr() }), refreshed).ticket.stackBaseOid).toBe('tip')
  })
})

describe('what a commit records', () => {
  it('bumps rev and appends one event with the stage and the status', () => {
    const { ticket } = ok(at('implement', running), handback('implement', 'pr-opened', '9', 9))
    expect(ticket.rev).toBe(1)
    expect(ticket.history).toEqual([{ at: LATER, action: 'stage-handback-pr-opened', actor: null, to: { stage: 'review', status: 'queued' }, legacy: null }])
  })

  it('leaves rev alone when nothing changed', () => {
    expect(ok(at('review', queued('retry'), pr()), handback('review', 'head-moved'))).toMatchObject({ changed: false, ticket: { rev: 0 } })
  })

  it('bounds the history', () => {
    let ticket = at('implement', queued())
    for (let i = 0; i < 60; i++) {
      ticket = ok(ticket, ticket.status.kind === 'queued' ? { kind: 'claim', stage: 'implement' } : { kind: 'rollback', stage: 'implement' }).ticket
    }
    expect(ticket.history).toHaveLength(60)
    for (let i = 0; i < 60; i++) {
      ticket = ok(ticket, ticket.status.kind === 'queued' ? { kind: 'claim', stage: 'implement' } : { kind: 'rollback', stage: 'implement' }).ticket
    }
    expect(ticket.history).toHaveLength(100)
  })

  it.each([
    ['approved', 1],
    ['needs-revision', 1],
    ['checks-pending', 0],
    ['rebase-required', 0],
    ['head-moved', 0],
  ])('review %s counts %i review cycles', (token, cycles) => {
    expect(ok(at('review', running, { ...pr(), reviewCycles: 2 }), handback('review', token)).ticket.reviewCycles).toBe(2 + cycles)
  })

  it('does not count an adopted verdict', () => {
    const adopted: TicketEvent = { kind: 'handback', stage: 'review', token: 'approved', arg: null, pr: null, via: 'adopt' }
    expect(ok(at('review', running, pr()), adopted).ticket.reviewCycles).toBe(0)
  })

  it.each([
    [{ kind: 'claim', stage: 'plan' }, 'stage-claim'],
    [{ kind: 'rollback', stage: 'plan' }, 'stage-rollback'],
    [{ kind: 'error-reset', stage: 'plan' }, 'stage-error-reset'],
    [{ kind: 'blocked', stage: 'implement' }, 'stage-blocked'],
    [{ kind: 'resumed-turn', stage: 'implement' }, 'stage-unblocked'],
    [{ kind: 'merged' }, 'mirror-merged'],
    [handback('review', 'approved'), 'stage-handback-approved'],
    [{ ...handback('review', 'approved'), via: 'adopt' }, 'stage-adopt-approved'],
    [handback('refresh', 'refreshed', 'clean'), 'stage-handback-refreshed-clean'],
  ] as const)('names %j %s in the audit log', (event, action) => {
    expect(actionOf(event)).toBe(action)
  })
})

describe('track and gate, the two creations', () => {
  it.each([false, true])('tracks an untracked issue queued for planning, autoPlan %s', (autoPlan) => {
    const { ticket } = ok(null, { kind: 'track', autoPlan })
    expect(ticket).toMatchObject({ rev: 0, ticket: 843, pr: null, stage: 'plan', status: { kind: 'queued', reason: 'new', since: LATER }, autoPlan })
    expect(ticket.history).toEqual([{ at: LATER, action: 'claim-issue', actor: null, to: { stage: 'plan', status: 'queued' }, legacy: null }])
  })

  it('gates an untracked pull request held at review, under the issue its branch names', () => {
    const result = applyEvent(null, { kind: 'gate', issue: 12 }, { ...CTX, ref: { kind: 'pull-request', number: 40 } })
    expect(result).toMatchObject({ ok: true, ticket: { ticket: 12, pr: { number: 40, approvedAt: null }, stage: 'review', status: { kind: 'held', on: 'paused', detail: 'stopped' } } })
    expect(result.ok && result.ticket.history.map((row) => row.action)).toEqual(['gate-pull-request'])
  })

  it('gates a pull request under its own number when no issue is named', () => {
    const result = applyEvent(null, { kind: 'gate', issue: null }, { ...CTX, ref: { kind: 'pull-request', number: 40 } })
    expect(result).toMatchObject({ ok: true, ticket: { ticket: 40 } })
  })

  it.each([{ kind: 'track', autoPlan: false }, { kind: 'gate', issue: null }] as const)('refuses a %j of a ticket the record already holds', (event) => {
    expect(refusal(at('plan', queued()), event)).toBe('moved')
  })
})

describe('accepts', () => {
  it('says whether the table would take an event, committing nothing', () => {
    const ticket = at('implement', queued())
    expect(accepts(ticket, { kind: 'claim', stage: 'implement' }, CTX.ref, REPO)).toBe(true)
    expect(accepts(ticket, { kind: 'rollback', stage: 'implement' }, CTX.ref, REPO)).toBe(false)
    expect(accepts(null, { kind: 'claim', stage: 'implement' }, CTX.ref, REPO)).toBe(false)
    expect(ticket.rev).toBe(0)
  })
})

describe('ticketEventOf', () => {
  const outcome = (kind: Extract<StageEvent, { kind: 'outcome' }>['outcome'], token: string | null = null, arg: string | null = null): StageEvent => ({ kind: 'outcome', outcome: kind, handback: token === null ? null : { token, arg }, plan: null })

  it.each([
    [{ kind: 'claim' }, 'refresh', { kind: 'claim', stage: 'refresh' }],
    [{ kind: 'rollback' }, 'impl', { kind: 'rollback', stage: 'implement' }],
    [{ kind: 'resumed-turn' }, 'impl', { kind: 'resumed-turn', stage: 'implement' }],
    [{ kind: 'resumed-turn' }, 'review', null],
    [outcome('blocked'), 'impl', { kind: 'blocked', stage: 'implement' }],
    [outcome('blocked'), 'plan', null],
    [outcome('error'), 'revise', { kind: 'error-reset', stage: 'revise' }],
    [outcome('questions'), 'impl', null],
    [outcome('interrupted'), 'impl', null],
    [outcome('usage-limit'), 'impl', null],
    [outcome('completed'), 'plan', null],
    [outcome('completed', 'pr-opened', '#8'), 'impl', { kind: 'handback', stage: 'implement', token: 'pr-opened', arg: '#8', pr: 8, via: 'session' }],
    [{ kind: 'adopt', handback: { token: 'approved', arg: null } }, 'review', { kind: 'handback', stage: 'review', token: 'approved', arg: null, pr: null, via: 'adopt' }],
  ] as const)('%j in %s mode', (event, mode, expected) => {
    expect(ticketEventOf(event, mode)).toEqual(expected)
  })
})

describe('unusable hand-backs', () => {
  const planWritten = (plan: StagePlanFile | null): StageEvent => ({ kind: 'outcome', outcome: 'completed', handback: { token: 'plan-written', arg: null }, plan })
  const done = (mode: StageMode, token: string, arg: string | null = null) => handbackRefusal({ kind: 'outcome', outcome: 'completed', handback: { token, arg }, plan: null }, mode)

  it('completed with no hand-back line is no-handback', () => {
    expect(handbackRefusal({ kind: 'outcome', outcome: 'completed', handback: null, plan: null }, 'plan')).toBe('no-handback')
  })

  it.each([
    [null, 'no-plan-file'],
    [{ kind: 'missing', detail: 'EACCES' }, 'no-plan-file'],
    [{ kind: 'empty' }, 'empty-plan-file'],
    [{ kind: 'read', body: 'body' }, null],
  ] as const)('plan-written with plan file %j is %s', (plan, refusal) => {
    expect(handbackRefusal(planWritten(plan), 'plan')).toBe(refusal)
  })

  it.each([
    ['plan', 'approved', null],
    ['review', 'plan-written', null],
    ['impl', 'pr-opened', null],
    ['impl', 'pr-opened', 'eight'],
    ['refresh', 'refreshed', null],
    ['refresh', 'refreshed', 'dirty'],
    ['plan', 'Plan-Written', null],
  ] as const)('%s %s %s is unknown-handback', (mode, token, arg) => {
    expect(done(mode, token, arg)).toBe('unknown-handback')
  })

  it('reads no labels, so it can run before any read, and passes the events that carry no hand-back', () => {
    expect(done('impl', 'pr-opened', '#8')).toBeNull()
    expect(handbackRefusal({ kind: 'claim' }, 'impl')).toBeNull()
  })
})

describe('helpers', () => {
  it('the vocabulary covers every stage mode, and refresh shares escalated with revise', () => {
    expect(Object.keys(HANDBACK_TOKENS).sort()).toEqual(['impl', 'plan', 'refresh', 'review', 'revise'])
    expect(HANDBACK_TOKENS.refresh).toContain('escalated')
  })

  it('plan and impl write issues, the rest pull requests, and every mode has a stage', () => {
    expect(['plan', 'impl', 'review', 'revise', 'refresh'].map((mode) => itemKindFor(mode as StageMode))).toEqual(['issue', 'issue', 'pull-request', 'pull-request', 'pull-request'])
    expect(['plan', 'impl', 'review', 'revise', 'refresh'].map((mode) => stageOfMode(mode as StageMode))).toEqual(['plan', 'implement', 'review', 'revise', 'refresh'])
  })

  it('pullRequestNumberOf accepts #n and n only', () => {
    expect(pullRequestNumberOf('#12')).toBe(12)
    expect(pullRequestNumberOf('12')).toBe(12)
    expect(pullRequestNumberOf('#0')).toBeNull()
    expect(pullRequestNumberOf('#12 more')).toBeNull()
    expect(pullRequestNumberOf(null)).toBeNull()
  })

  it('eventWrites skips the outcomes that wait for the session or for Resume', () => {
    const outcome = (kind: Extract<StageEvent, { kind: 'outcome' }>['outcome'], mode: StageMode) => eventWrites({ kind: 'outcome', outcome: kind, handback: null, plan: null }, mode)
    expect([outcome('questions', 'impl'), outcome('interrupted', 'impl'), outcome('usage-limit', 'impl'), outcome('blocked', 'review')]).toEqual([false, false, false, false])
    expect([outcome('blocked', 'impl'), outcome('completed', 'plan'), outcome('error', 'plan')]).toEqual([true, true, true])
  })
})
