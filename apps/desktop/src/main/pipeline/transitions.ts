// Pure: the (ticket, event) → ticket table. No I/O — the store commits what this returns, and only after it is persisted.
import { HISTORY_CAP } from '@/main/pipeline/state/migrate'
import { applyMove } from '@/main/pipeline/moves'
import { applyRunChange } from '@/main/pipeline/runs'
import type { PipelineItemKind } from '@/types/github'
import type { TicketRef } from '@/types/pipeline-state'
import { stageOfMode, type StageEvent, type StageMode, type StateEvent, type TableResult, type TicketEvent } from '@/types/stage-labels'
import type { StageHandback } from '@/types/stage-session'
import type { HandoffRefusal } from '@/types/tick'
import type { Event, Stage, Status, Ticket } from '@/utils/pipeline/ticket'
import type { RepoId } from '@/utils/repos'
import { HANDBACK_TOKENS, handbackArgProblem, pullRequestNumberOf } from '@/utils/stage/handback-tokens'

// A review hand-back that is a verdict on the head ends one review cycle; the other tokens re-queue the same head.
const NON_VERDICT_TOKENS: readonly string[] = ['rebase-required', 'head-moved', 'checks-pending']

export function itemKindFor(mode: StageMode): PipelineItemKind {
  return mode === 'plan' || mode === 'impl' ? 'issue' : 'pull-request'
}

/** The hand-back a completed outcome or an adoption carries, `undefined` for any other event. */
function handbackOf(event: StageEvent): StageHandback | null | undefined {
  if (event.kind === 'adopt') return event.handback
  return event.kind === 'outcome' && event.outcome === 'completed' ? event.handback : undefined
}

/** Why a finished stage's `handback` call cannot be acted on — checked before any read, since it never changes. An adopted hand-back's plan is already in the issue body, so it needs no plan file. */
export function handbackRefusal(event: StageEvent, mode: StageMode): HandoffRefusal | null {
  const handback = handbackOf(event)
  if (handback === undefined) return null
  if (handback === null) return 'no-handback'
  if (!HANDBACK_TOKENS[mode].includes(handback.token) || handbackArgProblem(mode, handback.token, handback.arg) !== null) return 'unknown-handback'
  if (event.kind === 'outcome' && mode === 'plan' && handback.token === 'plan-written') {
    if (event.plan === null || event.plan.kind === 'missing') return 'no-plan-file'
    if (event.plan.kind === 'empty') return 'empty-plan-file'
  }
  return null
}

/** Whether an event writes anything at all — the rest wait for the session to carry on or for Resume/Restart. */
export function eventWrites(event: StageEvent, mode: StageMode): boolean {
  if (event.kind !== 'outcome') return true
  if (event.outcome === 'blocked') return mode === 'impl'
  return event.outcome === 'completed' || event.outcome === 'error'
}

function handbackEvent(stage: Stage, handback: StageHandback, via: 'session' | 'adopt'): StateEvent {
  return { kind: 'handback', stage, token: handback.token, arg: handback.arg, pr: stage === 'implement' ? pullRequestNumberOf(handback.arg) : null, via }
}

/** The table event a stage event stands for; `null` when the stage event writes nothing. */
export function ticketEventOf(event: StageEvent, mode: StageMode): StateEvent | null {
  const stage = stageOfMode(mode)
  switch (event.kind) {
    case 'claim':
      return event.stackedOn === undefined ? { kind: 'claim', stage } : { kind: 'claim', stage, stackedOn: event.stackedOn }
    case 'rollback':
      return { kind: 'rollback', stage }
    case 'resumed-turn':
      return mode === 'impl' ? { kind: 'resumed-turn', stage: 'implement' } : null
    case 'plan-presented':
    case 'plan-reopened':
      return { kind: event.kind }
    case 'plan-replanned':
      return { kind: event.kind, reason: event.reason, actor: event.actor }
    case 'adopt':
      return handbackEvent(stage, event.handback, 'adopt')
    case 'outcome':
      switch (event.outcome) {
        case 'completed':
          return event.handback === null ? null : handbackEvent(stage, event.handback, 'session')
        case 'blocked':
          return mode === 'impl' ? { kind: 'blocked', stage: 'implement' } : null
        case 'error':
          return { kind: 'error-reset', stage }
        case 'questions':
        case 'interrupted':
        case 'usage-limit':
          return null
      }
  }
}

export interface TableContext {
  readonly at: string
  readonly actor: string | null
  readonly repo: RepoId
  /** The half the event names; a missing ticket is created from it. */
  readonly ref: TicketRef
}

const MOVED: TableResult = { ok: false, reason: 'moved' }
const UNKNOWN: TableResult = { ok: false, reason: 'unknown-handback' }

interface Next {
  readonly stage: Stage
  readonly status: Status
  readonly pr?: Ticket['pr']
  readonly stackedOn?: number | null
  readonly stackBaseOid?: null
  readonly stackDropOid?: null
  readonly replan?: Ticket['replan']
}

const queued = (at: string, reason: 'new' | 'changes-requested' | 'retry' = 'new'): Status => ({ kind: 'queued', reason, since: at })
const waiting = (gate: 'plan-approval' | 'merge' | 'escalation'): Status => ({ kind: 'waiting-on-you', gate, detail: '' })

/** The audit verb an event is recorded under. */
export function actionOf(event: StateEvent): string {
  switch (event.kind) {
    case 'claim':
      return 'stage-claim'
    case 'rollback':
      return 'stage-rollback'
    case 'error-reset':
      return 'stage-error-reset'
    case 'blocked':
      return 'stage-blocked'
    case 'resumed-turn':
      return 'stage-unblocked'
    case 'plan-presented':
      return 'stage-plan-presented'
    case 'plan-reopened':
      return 'stage-plan-reopened'
    case 'plan-replanned':
      return 'stage-plan-replanned'
    case 'merged':
      return 'mirror-merged'
    case 'stack-base':
      return 'stack-base'
    case 'restacked':
      return 'stack-restacked'
    case 'track':
      return 'claim-issue'
    case 'gate':
      return 'gate-pull-request'
    case 'operator':
      return event.move.kind
    case 'handback': {
      const prefix = event.via === 'adopt' ? 'stage-adopt' : 'stage-handback'
      return `${prefix}-${event.token}${event.token === 'refreshed' ? `-${event.arg ?? ''}` : ''}`
    }
  }
}

function handbackNext(ticket: Ticket, event: Extract<StateEvent, { kind: 'handback' }>, at: string): Next | TableResult {
  const { pr } = ticket
  const unapproved = pr === null ? null : { ...pr, approvedAt: null }
  switch (`${event.stage}:${event.token}`) {
    case 'plan:plan-written':
      return { stage: 'plan', status: waiting('plan-approval') }
    case 'plan:needs-stronger-model':
      return ticket.replan !== null || event.arg === null ? MOVED : { stage: 'plan', status: queued(at), replan: { by: 'agent', reason: event.arg, at } }
    case 'implement:pr-opened':
      return event.pr === null ? UNKNOWN : { stage: 'review', status: queued(at), pr: { number: event.pr, approvedAt: null } }
    case 'review:approved':
      return { stage: 'merge', status: waiting('merge'), pr: pr === null ? null : { ...pr, approvedAt: at } }
    case 'review:needs-revision':
      return { stage: 'revise', status: queued(at, 'changes-requested') }
    case 'review:checks-pending':
      return { stage: 'review', status: waiting('escalation') }
    case 'review:rebase-required':
      return { stage: 'refresh', status: queued(at) }
    case 'review:head-moved':
    case 'revise:revised':
      return { stage: 'review', status: queued(at) }
    case 'revise:escalated':
      return { stage: 'revise', status: waiting('escalation') }
    case 'refresh:refreshed': {
      const caughtUp = ticket.stackedOn === null ? ({ stackBaseOid: null, stackDropOid: null } as const) : ({ stackDropOid: null } as const)
      if (event.arg === 'resolved') return { stage: 'review', status: queued(at), pr: unapproved, ...caughtUp }
      if (event.arg !== 'clean') return UNKNOWN
      return pr !== null && pr.approvedAt !== null ? { stage: 'merge', status: waiting('merge'), ...caughtUp } : { stage: 'review', status: queued(at), ...caughtUp }
    }
    case 'refresh:escalated':
      return { stage: 'refresh', status: waiting('escalation'), pr: unapproved }
    default:
      return UNKNOWN
  }
}

/** The statuses a hand-back may settle: the session's own `running`, or the `queued retry` a liveness reset left. A `pr-opened` also settles a blocked or freshly queued issue, and an adopted review approval settles any queued review ticket. */
function settles(ticket: Ticket, event: Extract<StateEvent, { kind: 'handback' }>): boolean {
  if (ticket.stage !== event.stage) return false
  const { status } = ticket
  if (status.kind === 'running') return true
  if (event.token === 'pr-opened') return status.kind === 'blocked' || status.kind === 'queued'
  if (event.via === 'adopt' && event.stage === 'review' && event.token === 'approved') return status.kind === 'queued'
  return status.kind === 'queued' && status.reason === 'retry'
}

function stageEventNext(ticket: Ticket, event: Exclude<StateEvent, { kind: 'track' | 'gate' | 'merged' | 'operator' | 'stack-base' | 'restacked' }>, at: string): Next | TableResult {
  const { status } = ticket
  switch (event.kind) {
    case 'claim': {
      if (status.kind !== 'queued' || ticket.stage !== event.stage) return MOVED
      const running: Next = { stage: event.stage, status: { kind: 'running', runId: null } }
      return event.stage === 'implement' && event.stackedOn !== undefined ? { ...running, stackedOn: event.stackedOn } : running
    }
    case 'rollback':
    case 'error-reset':
      return ticket.stage === event.stage && (status.kind === 'running' || (status.kind === 'blocked' && event.stage === 'implement')) ? { stage: event.stage, status: queued(at, 'retry') } : MOVED
    case 'blocked':
      return status.kind === 'running' && ticket.stage === 'implement' ? { stage: 'implement', status: { kind: 'blocked', on: [], reason: '' } } : MOVED
    case 'resumed-turn':
      return status.kind === 'blocked' && ticket.stage === 'implement' ? { stage: 'implement', status: { kind: 'running', runId: null } } : MOVED
    case 'plan-presented': {
      if (ticket.stage !== 'plan') return MOVED
      if (status.kind === 'running') return { stage: 'plan', status: waiting('plan-approval') }
      return status.kind === 'waiting-on-you' && status.gate === 'plan-approval' ? { ticket, changed: false, ok: true } : MOVED
    }
    case 'plan-reopened': {
      if (ticket.stage !== 'plan') return MOVED
      if (status.kind === 'waiting-on-you' && status.gate === 'plan-approval') return { stage: 'plan', status: { kind: 'running', runId: null } }
      return status.kind === 'running' ? { ticket, changed: false, ok: true } : MOVED
    }
    case 'plan-replanned': {
      if (ticket.stage !== 'plan' || ticket.replan !== null || status.kind !== 'waiting-on-you' || status.gate !== 'plan-approval') return MOVED
      return { stage: 'plan', status: queued(at), replan: { by: 'operator', reason: event.reason, at } }
    }
    case 'handback': {
      if (!settles(ticket, event)) return MOVED
      const next = handbackNext(ticket, event, at)
      const alreadyThere = event.token === 'head-moved' && ticket.stage === 'review' && status.kind === 'queued'
      return alreadyThere ? { ticket, changed: false, ok: true } : next
    }
  }
}

function isVerdict(event: StateEvent): boolean {
  return event.kind === 'handback' && event.via === 'session' && event.stage === 'review' && HANDBACK_TOKENS.review.includes(event.token) && !NON_VERDICT_TOKENS.includes(event.token)
}

/** Why a plan moved to a stronger model, for the two events that move it. */
function switchReason(event: StateEvent): string | undefined {
  if (event.kind === 'plan-replanned') return event.reason
  return event.kind === 'handback' && event.token === 'needs-stronger-model' ? (event.arg ?? undefined) : undefined
}

/** Records one change on the ticket: its `rev`, its history row, and a review verdict's cycle. A `null` ticket is a creation. */
function commit(ticket: Ticket | null, next: Ticket, event: StateEvent, ctx: TableContext): TableResult {
  const actor = event.kind === 'operator' || event.kind === 'plan-replanned' ? event.actor : ctx.actor
  const reason = switchReason(event)
  const row: Event = { at: ctx.at, action: actionOf(event), actor, to: { stage: next.stage, status: next.status.kind }, legacy: null, ...(reason === undefined ? {} : { reason }) }
  return {
    ok: true,
    changed: true,
    ticket: { ...next, rev: (ticket?.rev ?? -1) + 1, reviewCycles: (ticket?.reviewCycles ?? 0) + (isVerdict(event) ? 1 : 0), history: [...(ticket?.history ?? []), row].slice(-HISTORY_CAP) },
  }
}

/** A ticket's creation: only an untracked item takes it. */
function creationResult(ticket: Ticket | null, event: Extract<StateEvent, { kind: 'track' | 'gate' }>, ctx: TableContext): TableResult {
  if (ticket !== null) return MOVED
  const base = { repo: ctx.repo, rev: 0, stackedOn: null, stackBaseOid: null, stackDropOid: null, replan: null, reviewCycles: 0, history: [], runs: [], mirror: { written: [], failure: null } }
  const created: Ticket =
    event.kind === 'track'
      ? { ...base, ticket: ctx.ref.number, stage: 'plan', status: queued(ctx.at), pr: null, autoPlan: event.autoPlan }
      : { ...base, ticket: event.issue ?? ctx.ref.number, stage: 'review', status: { kind: 'held', on: 'paused', detail: 'stopped' }, pr: { number: ctx.ref.number, approvedAt: null }, autoPlan: false }
  return commit(null, created, event, ctx)
}

function operatorResult(ticket: Ticket, event: Extract<StateEvent, { kind: 'operator' }>, ctx: TableContext): TableResult {
  const next = applyMove(ticket, event.move, ctx.at)
  if (next === null) return MOVED
  return commit(ticket, { ...ticket, stage: next.stage, status: next.status, pr: next.pr === undefined ? ticket.pr : next.pr }, event, ctx)
}

/** Whether the table would take the event from where the ticket stands now; nothing is committed. */
export function accepts(ticket: Ticket | null, event: TicketEvent, ref: TicketRef, repo: RepoId): boolean {
  return applyEvent(ticket, event, { at: '1970-01-01T00:00:00.000Z', actor: null, repo, ref }).ok
}

/** What the table makes of one event: the next ticket, or a refusal when the ticket is not where the event expects it. A missing ticket exists only for a `track` or `gate` event, which creates it. */
export function applyEvent(ticket: Ticket | null, event: TicketEvent, ctx: TableContext): TableResult {
  if (event.kind === 'track' || event.kind === 'gate') return creationResult(ticket, event, ctx)
  if (ticket === null) return MOVED
  if (event.kind === 'operator') return operatorResult(ticket, event, ctx)
  if (event.kind === 'run-start' || event.kind === 'run') return applyRunChange(ticket, event, ctx.at)
  if (event.kind === 'merged') {
    return ticket.status.kind === 'done' ? { ok: true, ticket, changed: false } : commit(ticket, { ...ticket, stage: 'merge', status: { kind: 'done', at: ctx.at } }, event, ctx)
  }
  if (event.kind === 'stack-base') {
    return ticket.stackBaseOid === event.oid ? { ok: true, ticket, changed: false } : { ok: true, changed: true, ticket: { ...ticket, rev: ticket.rev + 1, stackBaseOid: event.oid } }
  }
  if (event.kind === 'restacked') {
    const releasing = event.stackedOn === null && ticket.stackBaseOid !== null
    const dropOid = releasing ? (event.dropOid ?? ticket.stackDropOid ?? ticket.stackBaseOid) : event.dropOid === undefined ? ticket.stackDropOid : event.dropOid
    const baseOid = releasing ? null : ticket.stackBaseOid
    if (ticket.stackedOn === event.stackedOn && ticket.stackDropOid === dropOid && ticket.stackBaseOid === baseOid) return { ok: true, ticket, changed: false }
    return commit(ticket, { ...ticket, stackedOn: event.stackedOn, stackBaseOid: baseOid, stackDropOid: dropOid }, event, ctx)
  }
  const next = stageEventNext(ticket, event, ctx.at)
  if ('ok' in next) return next
  return commit(ticket, { ...ticket, stage: next.stage, status: next.status, pr: next.pr === undefined ? ticket.pr : next.pr, stackedOn: next.stackedOn === undefined ? ticket.stackedOn : next.stackedOn, stackBaseOid: next.stackBaseOid === undefined ? ticket.stackBaseOid : next.stackBaseOid, stackDropOid: next.stackDropOid === undefined ? ticket.stackDropOid : next.stackDropOid, replan: next.replan === undefined ? ticket.replan : next.replan }, event, ctx)
}
