// Pure projection onto the sidebar — one group per registered repository, plus the sessions that
// belong to none.
import { holdOf } from '@/utils/repo-hold'
import { isConfigError, isReadyRepo, repoShortName } from '@/utils/repos'
import type { RepoId, RepoProblem, RepositoryEntry } from '@/utils/repos'
import { isEndedRunTranscript, isLiveStageSession, isRunningSession, openHandbackOf } from '@/utils/stage/live'
import type { Run } from '@/utils/pipeline/ticket'
import type { BoardSnapshot, NeedsYouItem } from '@/types/board'
import type { DispatchOwner } from '@/types/dispatch'
import type { HostedSessionSnapshot, SessionMarks } from '@/types/hosting'
import { orderSessions } from '@/utils/shell/session-order'
import type { TicketIndex } from '@/types/ticket'
import { repoNeedsYou } from '@/renderer/pipeline/needs-you'
import { ticketIndex, ticketLabel, ticketLabelFor } from '@/utils/tickets/ticket'
import type { PhaseTone } from '@/types/components'
import type { NotReadyNotice, PipelineRow, PipelineSessionRow, RepoPill, RunStateDisplay, SidebarModel } from '@/types/shell'
import type { Readiness } from '@/renderer/components/readiness'
import { PILL_FAILED, PILL_LOADING, PILL_TIMED_OUT } from '@/renderer/app/repo-pill'
import { liveStageOf, STAGE_TABLE, stageNameOf, ticketViewOfItem } from '@/utils/pipeline/stages'
import { phaseTone } from '@/renderer/pipeline/phase-model'

function statusTextOf(tone: PhaseTone, phaseName: string): string {
  return tone.palette === 'needs-you' ? 'Needs you' : phaseName
}

/** Every sidebar row is a live session, so its dot pulses. */
function runningTone(tone: PhaseTone): PhaseTone {
  return { ...tone, pulse: true }
}

function operatorNeeded(session: HostedSessionSnapshot): boolean {
  return session.pendingPermissions.length > 0 || openHandbackOf(session) !== null
}

function sessionsFor(repoId: RepoId, index: TicketIndex, needsYouNumbers: ReadonlySet<number>): PipelineSessionRow[] {
  const rows: PipelineSessionRow[] = []
  for (const ticket of index.tickets) {
    const item = ticket.primary
    const view = ticketViewOfItem(item)
    if (view === null || view.status.kind === 'done') continue
    const runs = item.ticket?.runs ?? []
    const liveAgent = item.agents.find((a) => a.activity === 'active' && !isEndedRunTranscript(a.sessionId, runs))
    const liveSession = item.sessions.find((s) => s.activity === 'active' && !isEndedRunTranscript(s.sessionId, runs))
    if (liveAgent === undefined && liveSession === undefined) continue

    const waits = view.status.kind === 'waiting-on-you' || needsYouNumbers.has(ticket.ref.number)
    const tone = runningTone(phaseTone({ view, active: true, waitingOnYou: false, operatorNeeded: waits }))
    const transcript: PipelineSessionRow['transcript'] =
      liveAgent !== undefined ? { sessionId: liveAgent.sessionId, agentId: liveAgent.agentId } : liveSession !== undefined ? { sessionId: liveSession.sessionId, agentId: null } : null

    const phaseName = stageNameOf(view)
    rows.push({ key: `${repoId}-${ticket.ref.number}`, repoId, number: ticket.ref.number, label: ticketLabel(ticket.ref), tone, statusText: statusTextOf(tone, phaseName), phaseName, sessionKey: null, transcript })
  }
  return rows
}

function runsOfStage(stage: NonNullable<HostedSessionSnapshot['stage']>, index: TicketIndex): readonly Run[] {
  return index.byNumber.get(stage.number)?.primary.ticket?.runs ?? []
}

function ticketNumberOf(stage: NonNullable<HostedSessionSnapshot['stage']>, index: TicketIndex): number {
  return index.byNumber.get(stage.number)?.ref.number ?? stage.number
}

/** A live stage session's own row. A permission prompt or a blocked report means the operator is needed, whatever phase it is in. `repoId` is passed in rather than read off `session` — this is only ever called once `session.repoId` has already been narrowed to match it. */
function stageRowFor(repoId: RepoId, session: HostedSessionSnapshot, index: TicketIndex, prefix: string): PipelineSessionRow {
  const stage = session.stage
  if (stage === null) throw new Error('stageRowFor called with a non-stage snapshot')
  const label = session.title ?? ticketLabelFor(index, prefix, stage.number, 'issue')
  const live = liveStageOf(stage.agent, stage.stage ?? index.byNumber.get(stage.number)?.primary.ticket?.stage ?? null)
  const tone = runningTone(phaseTone({ view: { stage: live, status: { kind: 'running' } }, active: true, waitingOnYou: false, operatorNeeded: operatorNeeded(session) }))
  const phaseName = STAGE_TABLE[live].running.name
  return { key: session.sessionKey, repoId, number: ticketNumberOf(stage, index), label, tone, statusText: statusTextOf(tone, phaseName), phaseName, sessionKey: session.sessionKey, transcript: null }
}

export function phaseLineOf(row: Pick<PipelineSessionRow, 'tone' | 'phaseName'>): string {
  return row.tone.palette === 'needs-you' ? `${row.phaseName} · Needs you` : row.phaseName
}

/** A `draining` repo reads `stopped` only on positive evidence that nothing is left: a non-blind tick with no claims and no live stage session. A missing or blind tick reports `claims: []`, which must not pass for a quiet repo. */
export function displayRunState(snapshot: BoardSnapshot | undefined, repoId: RepoId, sessions: readonly HostedSessionSnapshot[]): RunStateDisplay {
  if (snapshot === undefined) return 'stopped'
  const persisted = snapshot.runStates.repositories.find((r) => r.repoId === repoId)?.state ?? 'paused'
  if (persisted === 'dispatching') return 'dispatching'
  if (persisted === 'paused') return 'stopped'

  const tick = snapshot.tick.find((t) => t.repoId === repoId)
  if (tick === undefined || tick.blind !== null || tick.claims.length > 0) return 'draining'
  const live = sessions.some((s) => isRunningSession(s.phase) && s.stage !== null && s.repoId === repoId)
  return live ? 'draining' : 'stopped'
}

/** Ownership gates the pill ahead of run state — `terminal` and `unreadable` have their own fixed pills,
 *  never `dispatching`/`draining`/`stopped`. */
function pillFor(readiness: Readiness, snapshot: BoardSnapshot | undefined, repoId: RepoId, owner: DispatchOwner, sessions: readonly HostedSessionSnapshot[]): RepoPill {
  if (readiness.kind === 'error') return { kind: 'error', timedOut: false, status: 'danger', label: PILL_FAILED, reason: readiness.reason }
  if (readiness.kind === 'timeout') return { kind: 'error', timedOut: true, status: 'danger', label: PILL_TIMED_OUT, reason: readiness.reason }
  if (readiness.kind === 'loading' || snapshot === undefined || snapshot.runStates.store.kind === 'unread') return { kind: 'loading', status: 'idle', label: PILL_LOADING }
  if (owner === 'terminal') return { kind: 'run-state', display: 'stopped', status: 'attention', label: 'Terminal' }
  if (snapshot.runStates.store.kind === 'unreadable' || owner === 'unreadable') return { kind: 'run-state', display: 'stopped', status: 'danger', label: 'Stopped' }

  const display = displayRunState(snapshot, repoId, sessions)
  if (display === 'dispatching') return { kind: 'run-state', display, status: 'success', label: 'Running' }
  if (display === 'draining') return { kind: 'run-state', display, status: 'attention', label: 'Draining' }
  return { kind: 'run-state', display, status: 'idle', label: 'Stopped' }
}

/** The run pill the sidebar shows for a repository, for a screen that has no sidebar row to read it from. */
export function repoRunPill(readiness: Readiness, snapshot: BoardSnapshot | undefined, repoId: RepoId, sessions: readonly HostedSessionSnapshot[]): RepoPill {
  const owner: DispatchOwner = snapshot?.dispatch.find((d) => d.repoId === repoId)?.owner ?? 'none'
  return pillFor(readiness, snapshot, repoId, owner, sessions)
}

/** Whether the Linear API key is known to be absent. `unknown` until the status has loaded. */
export type LinearKeyState = 'present' | 'missing' | 'unknown'

function noticeOf(problem: RepoProblem): NotReadyNotice {
  if (problem.kind === 'not-port-managed') return 'adopt'
  return isConfigError(problem) ? 'config-error' : 'not-ready'
}

/** Lists every live session, and their dots pulse — in red while the session needs the operator. A not-`ready` repository gets a bare row with no menu; before the first read a ready row's pill is loading. Every row carries its own user sessions, and the rest go to `otherSessions`. */
export function pipelinesModel(
  repos: readonly RepositoryEntry[],
  snapshot: BoardSnapshot | undefined,
  readiness: Readiness,
  needsYou: readonly NeedsYouItem[],
  sessions: readonly HostedSessionSnapshot[] = [],
  marks?: SessionMarks,
  linearKey: LinearKeyState = 'unknown',
): SidebarModel {
  const userSessions = orderSessions(sessions, marks)
  const registered = new Set<RepoId>(repos.map((entry) => entry.id))
  return {
    repos: repoRows(repos, snapshot, readiness, needsYou, sessions, userSessions, linearKey),
    otherSessions: userSessions.filter((session) => session.repoId === null || !registered.has(session.repoId)),
  }
}

function repoRows(
  repos: readonly RepositoryEntry[],
  snapshot: BoardSnapshot | undefined,
  readiness: Readiness,
  needsYou: readonly NeedsYouItem[],
  sessions: readonly HostedSessionSnapshot[],
  userSessions: readonly HostedSessionSnapshot[],
  linearKey: LinearKeyState,
): readonly PipelineRow[] {
  const needsYouNumbers = new Map<RepoId, Set<number>>()
  for (const item of needsYou) {
    const number = item.ticket?.number ?? item.number
    if (item.repoId === null || number === null) continue
    const numbers = needsYouNumbers.get(item.repoId) ?? new Set<number>()
    numbers.add(number)
    needsYouNumbers.set(item.repoId, numbers)
  }

  return repos.map((entry): PipelineRow => {
    const repoState = snapshot?.state.repositories.find((r) => r.repoId === entry.id)
    const prefix = repoState !== undefined && repoState.ok ? repoState.ticketPrefix : '#'
    const index = ticketIndex(repoState !== undefined && repoState.ok ? repoState.items : [], prefix)
    const stageSessions = sessions.filter((s) => s.stage !== null && s.repoId === entry.id && isLiveStageSession(s, runsOfStage(s.stage, index)))
    const stageRows = stageSessions.map((s) => stageRowFor(entry.id, s, index, prefix))
    const ownSessions = userSessions.filter((session) => session.repoId === entry.id)
    if (!isReadyRepo(entry)) return { ready: false, repoId: entry.id, name: entry.displayName, label: entry.displayName, notice: noticeOf(entry.problem), sessions: stageRows, userSessions: ownSessions }

    const tick = snapshot?.tick.find((t) => t.repoId === entry.id)
    const numbers = needsYouNumbers.get(entry.id) ?? new Set<number>()
    const dispatchStatus = snapshot?.dispatch.find((d) => d.repoId === entry.id)
    const owner: DispatchOwner = dispatchStatus?.owner ?? 'none'

    const itemRows = sessionsFor(entry.id, index, numbers)
    const stageNumbers = new Set(stageSessions.flatMap((s) => (s.stage !== null ? [ticketNumberOf(s.stage, index)] : [])))

    const held = holdOf(entry)
    const appNotInstalled = repoState !== undefined && !repoState.ok && repoState.reason === 'github-unavailable' && repoState.kind === 'app-not-installed'
    return {
      ready: true,
      repoId: entry.id,
      name: entry.config.repo,
      label: repoShortName(entry.config.repo),
      pill: pillFor(readiness, snapshot, entry.id, owner, sessions),
      owner,
      held,
      needsKey: entry.config.tracker === 'linear' && linearKey === 'missing',
      appNotInstalled,
      unreadableMessage: dispatchStatus?.unreadableMessage ?? null,
      inFlight: tick?.claims.length ?? 0,
      needsYouCount: held === null ? repoNeedsYou(needsYou, entry.id) : 0,
      sessions: [...itemRows.filter((row) => !stageNumbers.has(row.number)), ...stageRows],
      userSessions: ownSessions,
    }
  })
}
