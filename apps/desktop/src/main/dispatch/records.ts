import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import type { BudgetStatus, DispatchOwner, DispatcherState, ObservationRecord, OwnershipRead, RepoDispatchStatus, RunState, StageLivenessRead, StageRecord, StageSessionSummary } from '@/types/dispatch'
import type { InterruptedStage } from '@/types/stage'
import type { RunChange, StageLabelResult } from '@/types/stage-labels'
import type { EndedStage, StackLinkFailure, TickActionable } from '@/types/tick'
import type { RepoId } from '@/utils/repos'
import { descriptionOf } from '@/utils/tickets/key'
import { isLeftover } from '@/main/dispatch/stage/leftover'

/** The retry spacing after a failed launch, so a persistent failure does not relaunch on every pass. */
export const REDISPATCH_FLOOR_MS = 270_000

/** How long an ended session whose hand-back has not been classified still counts as live. Bounds a launcher that never reports an outcome. */
export const SETTLE_GRACE_MS = 120_000

/** What the dispatch loop keeps per repository besides its runs, which `Ticket.runs` holds. */
export interface RepoDispatcherState {
  owner: DispatchOwner
  dispatcherState: DispatcherState
  runState: RunState
  ownedSince: string | null
  unreadableMessage: string | null
  budgetReset: boolean
  budgetHolds: Map<number, number>
  budget: BudgetStatus | null
  observed: ObservationRecord[]
  observedWriteAt: Map<number, string>
  /** Launches between their claim and the launcher's return, as description → ticket number; the run record that proves the session is written inside that window. */
  launching: Map<string, number>
  /** `false` until the dispatcher's first `readOwnership` for this repository returns; `'unknown'` liveness is held until this flips. */
  ownershipRead: boolean
}

export function emptyRepoState(): RepoDispatcherState {
  return {
    owner: 'none',
    dispatcherState: { kind: 'idle' },
    runState: 'paused',
    ownedSince: null,
    unreadableMessage: null,
    budgetReset: false,
    budgetHolds: new Map(),
    budget: null,
    observed: [],
    observedWriteAt: new Map(),
    launching: new Map(),
    ownershipRead: false,
  }
}

export function ownerOf(ownership: OwnershipRead): DispatchOwner {
  return ownership.kind === 'absent' ? 'none' : ownership.kind
}

export function activeOrIdle(records: readonly StageRecord[]): DispatcherState {
  return records.length > 0
    ? { kind: 'active', recent: records.map((r) => ({ agent: r.agent, number: r.number, kind: r.kind, state: r.state, at: r.at, detail: r.detail, outcome: r.outcome, sessionKey: r.sessionKey, claudeSessionId: r.claudeSessionId, operatorJoinedAt: r.operatorJoinedAt, leftover: r.leftover })) }
    : { kind: 'idle' }
}

interface RunSync {
  readonly runId: string
  readonly change: RunChange
}

/** What the hosted sessions say about the runs still started: a session that is gone or ended ends its run, and an operator's first message into one is recorded. `ended` leaves the outcome untouched. */
export function syncChanges(records: readonly StageRecord[], snapshotOf: (sessionKey: SessionKey) => HostedSessionSnapshot | null): readonly RunSync[] {
  return records.flatMap((record): RunSync[] => {
    if (record.state !== 'started' || record.sessionKey === null) return []
    const snap = snapshotOf(record.sessionKey)
    const joined: RunSync[] = snap !== null && snap.operatorJoinedAt !== null && record.operatorJoinedAt === null ? [{ runId: record.runId, change: { kind: 'joined', at: snap.operatorJoinedAt } }] : []
    const ended: RunSync[] = snap === null || snap.phase === 'ended' ? [{ runId: record.runId, change: { kind: 'ended', outcome: null } }] : []
    return [...joined, ...ended]
  })
}

/** Drops the oldest non-live records first, never a live one, down to `limit`. */
export function boundRecords(records: readonly StageRecord[], limit: number): readonly StageRecord[] {
  if (records.length <= limit) return records
  const live = records.filter((r) => r.state === 'started')
  const rest = records.filter((r) => r.state !== 'started')
  const overflow = records.length - limit
  const dropped = Math.min(overflow, rest.length)
  const keptRest = rest.slice(dropped)
  const keptSet = new Set([...live, ...keptRest])
  return records.filter((r) => keptSet.has(r))
}

interface SelectDispatchesParams {
  readonly dispatchable: readonly TickActionable[]
  /** This repository's own bounded recent list, every state. */
  readonly recent: readonly StageRecord[]
  /** Numbers whose hand-back label write is still pending. */
  readonly pendingNumbers: ReadonlySet<number>
  readonly now: Date
}

/** An ended record with no outcome yet, still inside `SETTLE_GRACE_MS` of its end. */
function classifying(record: StageRecord, now: Date): boolean {
  const endedAt = record.endedAt === null ? Number.NaN : Date.parse(record.endedAt)
  return record.state === 'ended' && record.outcome === null && !Number.isNaN(endedAt) && now.getTime() - endedAt < SETTLE_GRACE_MS
}

/** Whether a run's effects are still landing: it is started, its hand-back is being classified or written, or it failed within the retry spacing — which a discarded leftover no longer holds. */
function unsettled(record: StageRecord, pendingNumbers: ReadonlySet<number>, now: Date): boolean {
  if (record.state === 'started') return true
  if (record.state === 'failed') return record.leftover?.discarded !== true && now.getTime() - Date.parse(record.at) < REDISPATCH_FLOOR_MS
  return classifying(record, now) || pendingNumbers.has(record.number)
}

/** Drops any candidate whose newest run for the same agent and number is unsettled. Everything else passes through in the candidates' own order. */
export function selectDispatches(params: SelectDispatchesParams): readonly TickActionable[] {
  const { dispatchable, recent, pendingNumbers, now } = params
  return dispatchable.filter((candidate) => {
    const matches = recent.filter((r) => r.agent === candidate.agent && r.number === candidate.number)
    if (matches.length === 0) return true
    const newest = matches.reduce((a, b) => (Date.parse(a.at) > Date.parse(b.at) ? a : b))
    return !unsettled(newest, pendingNumbers, now)
  })
}

/** The `${agent} #${number}` descriptions of sessions that ended but whose hand-back is still being classified or written: an ended record with no outcome inside the grace, or a number whose write is pending. A settling session is live — its hand-back is about to land. */
export function settlingDescriptions(prefix: string, records: readonly StageRecord[], pendingNumbers: ReadonlySet<number>, now: Date): readonly string[] {
  const out: string[] = []
  for (const record of records) {
    if (classifying(record, now) || (record.state !== 'failed' && pendingNumbers.has(record.number))) out.push(descriptionOf(prefix, record.agent, record.number))
  }
  return out
}

/** This repository's own ended stage-session records, newest per number — `main/pipeline/tick/repair.ts`'s session-shape evidence. */
export function endedStagesOf(records: readonly StageRecord[], resultFor: (runId: string) => StageLabelResult | null): readonly EndedStage[] {
  const newestByNumber = new Map<number, EndedStage>()
  for (const record of records) {
    if (record.state === 'started' || record.outcome === null) continue
    const labels = resultFor(record.runId)
    const candidate: EndedStage = { agent: record.agent, number: record.number, outcome: record.outcome.kind, at: record.at, labels }
    const existing = newestByNumber.get(record.number)
    if (existing === undefined || Date.parse(candidate.at) > Date.parse(existing.at)) newestByNumber.set(record.number, candidate)
  }
  return [...newestByNumber.values()]
}

export function liveStagesOf(records: readonly StageRecord[], prefix: string, launching: Iterable<string> = []): readonly string[] {
  return [...records.filter((r) => r.state === 'started').map((r) => descriptionOf(prefix, r.agent, r.number)), ...launching]
}

/** Live is a started run, a settling one, or a launch in flight. `'unknown'` for the one startup tick before ownership is read; `null` once confirmed not owned; `StageLiveness` once owned. */
export function stageLivenessOf(prefix: string, state: RepoDispatcherState | undefined, records: readonly StageRecord[], pendingNumbers: ReadonlySet<number>, interrupted: readonly InterruptedStage[], now: Date): StageLivenessRead {
  if (state === undefined || !state.ownershipRead) return 'unknown'
  if (state.owner !== 'app') return null
  return { live: [...liveStagesOf(records, prefix), ...settlingDescriptions(prefix, records, pendingNumbers, now), ...state.launching.keys()], interrupted: interrupted.filter((i) => !isLeftover(i)).map((i) => descriptionOf(prefix, i.agent, i.number)) }
}

export function liveStageSessionsOf(repoIds: readonly RepoId[], recordsOf: (repoId: RepoId) => readonly StageRecord[], nameOf: (repoId: RepoId) => string): readonly StageSessionSummary[] {
  return repoIds.flatMap((repoId) =>
    recordsOf(repoId)
      .filter((record) => record.state === 'started')
      .map((record) => ({ stage: record.stage, number: record.number, repoName: nameOf(repoId) })),
  )
}

export function statusOf(states: ReadonlyMap<RepoId, RepoDispatcherState>, interruptedOf: (repoId: RepoId) => readonly InterruptedStage[], stackLinksOf: (repoId: RepoId) => readonly StackLinkFailure[]): readonly RepoDispatchStatus[] {
  return [...states.entries()].map(([repoId, s]) => ({
    repoId,
    owner: s.owner,
    state: s.dispatcherState,
    runState: s.runState,
    ownedSince: s.ownedSince,
    unreadableMessage: s.unreadableMessage,
    budget: s.budget,
    observed: s.observed,
    interrupted: interruptedOf(repoId),
    stackLinks: s.owner === 'app' ? stackLinksOf(repoId) : [],
  }))
}
