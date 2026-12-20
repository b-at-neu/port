// Pure: the run half of the transition table, the projections over `Ticket.runs`, boot recovery and the unmatched-claim ladder. No I/O.
import { SOURCE_BASE_INTERVAL_MS } from '@/types/board'
import type { StageRecord } from '@/types/dispatch'
import type { InterruptedStage } from '@/types/stage'
import type { RunChange, RunEvent, TableResult } from '@/types/stage-labels'
import type { StageOutcome } from '@/types/stage-session'
import { isOpen, NETWORK_BACKOFF_MS, RUN_CAP, type Run, type Stage, type Ticket } from '@/utils/pipeline/ticket'

const MOVED: TableResult = { ok: false, reason: 'moved' }

/** A run closed because its ticket merged under it: finished, never waiting on anyone. */
export function isSuperseded(run: Run): boolean {
  return run.interruption?.reason === 'superseded-by-merge'
}

function outcomeFields(run: Run, outcome: StageOutcome): Run {
  return { ...run, outcome: outcome.kind, handback: outcome.handback, costUsd: outcome.costUsd ?? run.costUsd, failure: outcome.detail }
}

function interrupt(run: Run, change: Extract<RunChange, { kind: 'interrupted' }>, at: string): Run {
  const base = change.outcome === null ? run : outcomeFields(run, change.outcome)
  const retries = change.reason === 'network' ? run.networkRetries : 0
  const backoff = NETWORK_BACKOFF_MS[Math.min(retries, NETWORK_BACKOFF_MS.length - 1)] ?? 0
  const resetsAt = change.reason === 'network' ? new Date(Date.parse(at) + backoff).toISOString() : change.resetsAt
  return { ...base, costUsd: change.costUsd ?? base.costUsd, endedAt: run.endedAt ?? at, networkRetries: retries, asking: null, interruption: { reason: change.reason, detail: change.detail, at, resetsAt } }
}

/** The run after `change`, or the same object when nothing changes. */
function changed(run: Run, change: RunChange, at: string): Run {
  switch (change.kind) {
    case 'session':
      return run.claudeSessionId === null ? { ...run, claudeSessionId: change.claudeSessionId } : run
    case 'joined':
      return run.operatorJoinedAt === null ? { ...run, operatorJoinedAt: change.at } : run
    case 'handback':
      return { ...outcomeFields(run, change.outcome), asking: null }
    case 'ended': {
      const ended = change.outcome === null ? run : outcomeFields(run, change.outcome)
      return { ...ended, endedAt: run.endedAt ?? at, asking: null }
    }
    case 'asking':
      if (change.asking === null) return run.asking === null ? run : { ...run, asking: null }
      return isOpen(run) ? { ...run, asking: change.asking } : run
    case 'plan':
      return JSON.stringify(run.plan) === JSON.stringify(change.plan) ? run : { ...run, plan: change.plan }
    case 'interrupted':
      return interrupt(run, change, at)
    case 'leftover-discarded':
      return run.leftover === null || run.leftover.discardedAt !== null ? run : { ...run, leftover: { ...run.leftover, discardedAt: at } }
    case 'quit':
      return isOpen(run) ? interrupt(run, { kind: 'interrupted', reason: 'quit', detail: null, resetsAt: null, costUsd: null, outcome: null }, at) : run
    case 'resumed':
      return { ...run, sessionKey: change.sessionKey, endedAt: null, asking: null, interruption: null, outcome: null, handback: null, failure: null, plan: null, networkRetries: run.interruption?.reason === 'network' ? run.networkRetries + 1 : run.networkRetries }
    case 'cleared': {
      if (run.interruption === null) return run
      const open = run.outcome === null || run.outcome === 'questions' || run.outcome === 'blocked'
      return { ...run, interruption: null, endedAt: run.endedAt ?? at, outcome: open ? 'interrupted' : run.outcome }
    }
  }
}

/** Keeps the newest `RUN_CAP` runs; an open or interrupted run is never dropped. */
export function capped(runs: Run[]): Run[] {
  let excess = runs.length - RUN_CAP
  if (excess <= 0) return runs
  return runs.filter((run) => {
    if (excess > 0 && (run.interruption === null || isSuperseded(run)) && !isOpen(run)) {
      excess -= 1
      return false
    }
    return true
  })
}

/** A run binds its ticket's `running` status when the claim left it unbound at the run's stage. */
function binds(ticket: Ticket, run: Run): boolean {
  return run.endedAt === null && ticket.stage === run.stage && ticket.status.kind === 'running' && ticket.status.runId === null
}

function withRuns(ticket: Ticket, runs: Run[], run: Run | null): Ticket {
  if (run === null || !binds(ticket, run)) return { ...ticket, runs }
  return { ...ticket, rev: ticket.rev + 1, status: { kind: 'running', runId: run.id }, runs }
}

/** The run events of the table. None writes a history row, and only binding `status.runId` bumps `rev`. */
export function applyRunChange(ticket: Ticket, event: RunEvent, at: string): TableResult {
  if (event.kind === 'run-start') {
    const runs = capped([...ticket.runs.filter((run) => run.id !== event.run.id), event.run])
    return { ok: true, changed: true, ticket: withRuns(ticket, runs, event.run) }
  }
  const run = ticket.runs.find((candidate) => candidate.id === event.runId)
  if (run === undefined) return MOVED
  const next = changed(run, event.change, at)
  if (next === run) return { ok: true, ticket, changed: false }
  const runs = ticket.runs.map((candidate) => (candidate === run ? next : candidate))
  return { ok: true, changed: true, ticket: withRuns(ticket, runs, event.change.kind === 'resumed' ? next : null) }
}

export function ticketOfRun(tickets: readonly Ticket[], runId: string): Ticket | null {
  return tickets.find((ticket) => ticket.runs.some((run) => run.id === runId)) ?? null
}

export function interruptedOf(ticket: Ticket, run: Run): InterruptedStage | null {
  if (run.worktree === null) return null
  return {
    id: run.id,
    repoId: ticket.repo,
    agent: run.agent,
    number: run.item.number,
    kind: run.item.kind,
    stage: run.stage,
    model: run.model,
    ...(run.title === null ? {} : { title: run.title }),
    claudeSessionId: run.claudeSessionId,
    worktree: run.worktree,
    startedAt: run.startedAt,
    interruptedAt: run.interruption?.at ?? run.startedAt,
    reason: run.interruption?.reason ?? 'crash',
    detail: run.interruption?.detail ?? null,
    resetsAt: run.interruption?.resetsAt ?? null,
    costUsd: run.costUsd,
    networkRetries: run.networkRetries,
  }
}

export function interruptedRuns(tickets: readonly Ticket[]): readonly InterruptedStage[] {
  return tickets.flatMap((ticket) => ticket.runs.filter((run) => run.interruption !== null && !isSuperseded(run)).flatMap((run) => interruptedOf(ticket, run) ?? []))
}

export function openRuns(tickets: readonly Ticket[]): readonly InterruptedStage[] {
  return tickets.flatMap((ticket) => ticket.runs.filter(isOpen).flatMap((run) => interruptedOf(ticket, run) ?? []))
}

/** The outcome a run's own fields stand for; an interruption with none recorded reads as `interrupted`, and `null` means the run is still undecided. */
export function outcomeOf(run: Run): StageOutcome | null {
  const kind = run.outcome ?? (run.interruption === null ? null : 'interrupted')
  if (kind === null) return null
  return { kind, detail: run.failure, costUsd: run.costUsd, resetsAt: run.interruption?.resetsAt ?? null, worktree: run.outcome === 'completed' ? 'removed' : 'kept', operatorJoined: run.operatorJoinedAt !== null, handback: run.handback }
}

export function dispatchRecordOf(run: Run): StageRecord {
  const failed = run.worktree === null && run.failure !== null
  return {
    runId: run.id,
    sessionKey: run.sessionKey,
    agent: run.agent,
    stage: run.stage,
    number: run.item.number,
    kind: run.item.kind,
    state: failed ? 'failed' : run.endedAt === null ? 'started' : 'ended',
    at: run.startedAt,
    endedAt: failed ? null : run.endedAt,
    detail: failed ? run.failure : null,
    outcome: failed ? null : outcomeOf(run),
    claudeSessionId: run.claudeSessionId,
    operatorJoinedAt: run.operatorJoinedAt,
    leftover: run.leftover === null ? null : { path: run.leftover.path, discarded: run.leftover.discardedAt !== null },
  }
}

export interface RecoveredRuns {
  readonly changes: readonly { readonly repo: Ticket['repo']; readonly ticket: number; readonly runId: string; readonly change: RunChange }[]
}

/** What a restart makes of the runs on disk: a run open at boot lost its process and is `crash`. */
export function recoverRuns(tickets: readonly Ticket[]): RecoveredRuns {
  const changes: RecoveredRuns['changes'][number][] = []
  for (const ticket of tickets) {
    for (const run of ticket.runs) {
      if (isOpen(run)) changes.push({ repo: ticket.repo, ticket: ticket.ticket, runId: run.id, change: { kind: 'interrupted', reason: 'crash', detail: null, resetsAt: null, costUsd: null, outcome: null } })
    }
  }
  return { changes }
}

export interface StrandedRun {
  readonly ticket: Ticket
  readonly run: Run & { readonly sessionKey: NonNullable<Run['sessionKey']>; readonly endedAt: string; readonly handback: NonNullable<Run['handback']> }
}

/** Runs that ended `completed` with a hand-back while their ticket still runs them: the settle never landed. A run that ended with no hand-back belongs to the interrupted and stall paths. */
export function strandedRunsOf(tickets: readonly Ticket[]): readonly StrandedRun[] {
  return tickets.flatMap((ticket) => {
    if (ticket.status.kind !== 'running') return []
    const { runId } = ticket.status
    return ticket.runs.flatMap((run) => (run.id === runId && run.endedAt !== null && run.outcome === 'completed' && run.handback !== null && run.sessionKey !== null ? [{ ticket, run: { ...run, endedAt: run.endedAt, handback: run.handback, sessionKey: run.sessionKey } }] : []))
  })
}

export type UnmatchedClaim = 'no-record' | 'suspect' | 'reset' | 'capped'

/** The stall ladder for a claim neither live nor interrupted, read from the runs at the claim's stage. At most one automatic reset per stage visit; finished work (a hand-back) is never reset. */
export function unmatchedClaimOf(runs: readonly Run[], stage: Stage, readAt: string | null): UnmatchedClaim {
  const launched = runs.filter((run) => run.sessionKey !== null).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  const other = launched.findIndex((run) => run.stage !== stage)
  const visit = other === -1 ? launched : launched.slice(0, other)
  const [newest] = visit
  if (newest === undefined) return 'no-record'
  if (newest.handback !== null) return 'capped'
  if (newest.endedAt === null || readAt === null || Date.parse(readAt) < Date.parse(newest.endedAt) + SOURCE_BASE_INTERVAL_MS.github) return 'suspect'
  return visit.filter((run) => run.endedAt !== null && run.handback === null).length === 1 ? 'reset' : 'capped'
}
