// Pure merge of every source that knows a session worked on a ticket into one start-ordered list of links — renderer-safe, no I/O.
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { SessionIndexEntry } from '@/types/session-index'
import type { PhaseKey, StageLinkTarget, TicketSessionLink, TicketSessions } from '@/types/board'
import type { PortStageAgent } from '@/types/sessions'
import type { ReconciledItem, WorkSession } from '@/types/state'
import type { StageTag } from '@/types/stage-session'
import type { StageAgent } from '@/types/tick'
import type { RepoId } from '@/utils/repos'
import type { Event } from '@/utils/pipeline/ticket'
import { agentPhase, phaseOfEvent } from '@/utils/pipeline/stages'
import { isRunningSession } from '@/utils/stage/live'

interface TicketSessionsParams {
  readonly repoId: RepoId
  readonly targets: readonly StageLinkTarget[]
  readonly index: readonly SessionIndexEntry[]
  readonly snapshots: readonly HostedSessionSnapshot[]
  readonly issue: ReconciledItem | null
  readonly pullRequest: ReconciledItem | null
}

const TERMINAL_AGENT: Readonly<Record<PortStageAgent, StageAgent>> = { 'plan-agent': 'plan', 'impl-agent': 'impl', 'review-agent': 'review', 'revise-agent': 'revise' }

function targeted(tag: StageTag, targets: readonly StageLinkTarget[]): boolean {
  return targets.some((target) => target.number === tag.number && target.kind === tag.kind)
}

function stagePhase(tag: StageTag): PhaseKey {
  return agentPhase(tag.agent)
}

function startTime(link: TicketSessionLink): number {
  const time = Date.parse(link.at)
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time
}

/** Ascending by start time, an unparseable time last, ties broken on key so the order is total and stable across polls. */
export function compareSessionLinks(a: TicketSessionLink, b: TicketSessionLink): number {
  const x = startTime(a)
  const y = startTime(b)
  if (x !== y) return x < y ? -1 : 1
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0
}

function latest(a: string | null, b: string | null): string | null {
  if (a === null) return b
  if (b === null) return a
  return Date.parse(a) >= Date.parse(b) ? a : b
}

function stageLinkOf(tag: StageTag, entry: SessionIndexEntry | null, snapshot: HostedSessionSnapshot | null): TicketSessionLink {
  const live = snapshot !== null && isRunningSession(snapshot.phase)
  const state: TicketSessionLink['state'] = live ? 'live' : entry === null ? 'started' : entry.endedAt !== null ? 'ended' : 'started'
  return {
    key: snapshot !== null && live ? snapshot.sessionKey : (entry?.claudeSessionId ?? snapshot?.sessionKey ?? ''),
    who: { kind: 'stage', agent: tag.agent },
    phase: stagePhase(tag),
    state,
    at: entry?.startedAt ?? snapshot?.startedAt ?? '',
    endedAt: live ? null : (entry?.endedAt ?? null),
    lastActiveAt: entry?.lastActiveAt ?? null,
    costUsd: live ? (snapshot.usage?.costUsd ?? entry?.costUsd ?? null) : (entry?.costUsd ?? null),
    operatorJoined: (entry?.operatorJoinedAt ?? snapshot?.operatorJoinedAt ?? null) !== null,
    title: entry?.title ?? snapshot?.title ?? null,
    open: live ? { kind: 'session', sessionKey: snapshot.sessionKey } : { kind: 'transcript', sessionId: entry?.claudeSessionId ?? snapshot?.claudeSessionId ?? '', agentId: null },
  }
}

function stageLinks(params: TicketSessionsParams, liveById: ReadonlyMap<string, HostedSessionSnapshot>): { readonly placed: TicketSessionLink[]; readonly usedIds: Set<string> } {
  const placed: TicketSessionLink[] = []
  const usedIds = new Set<string>()
  const usedKeys = new Set<string>()

  for (const entry of params.index) {
    if (entry.stage === null || entry.repoId !== params.repoId || !targeted(entry.stage, params.targets)) continue
    const snapshot = liveById.get(entry.claudeSessionId) ?? null
    placed.push(stageLinkOf(entry.stage, entry, snapshot))
    usedIds.add(entry.claudeSessionId)
    if (snapshot !== null) usedKeys.add(snapshot.sessionKey)
  }

  for (const snapshot of params.snapshots) {
    const tag = snapshot.stage
    if (tag === null || !isRunningSession(snapshot.phase) || snapshot.repoId !== params.repoId || !targeted(tag, params.targets)) continue
    if (usedKeys.has(snapshot.sessionKey) || (snapshot.claudeSessionId !== null && usedIds.has(snapshot.claudeSessionId))) continue
    placed.push(stageLinkOf(tag, null, snapshot))
    if (snapshot.claudeSessionId !== null) usedIds.add(snapshot.claudeSessionId)
  }

  for (const item of [params.issue, params.pullRequest]) {
    for (const agent of item?.agents ?? []) {
      if (agent.stage === null || usedIds.has(agent.sessionId)) continue
      const stage = TERMINAL_AGENT[agent.stage]
      placed.push({
        key: `agent-${agent.agentId}`,
        who: { kind: 'stage', agent: stage },
        phase: agentPhase(stage),
        state: 'seen',
        at: agent.lastActivityAt,
        endedAt: null,
        lastActiveAt: agent.lastActivityAt,
        costUsd: null,
        operatorJoined: false,
        title: null,
        open: { kind: 'transcript', sessionId: agent.sessionId, agentId: agent.agentId },
      })
    }
  }
  return { placed, usedIds }
}

/** The phase the ticket was in when a session ran: the latest history event that moved it, at or before that time. */
function phaseAt(time: number, history: readonly Event[]): PhaseKey | null {
  let latest: Event | null = null
  for (const event of history) {
    const at = Date.parse(event.at)
    if (event.to === null || Number.isNaN(at) || at > time) continue
    if (latest === null || at >= Date.parse(latest.at)) latest = event
  }
  return latest === null ? null : phaseOfEvent(latest)
}

function manualLinks(params: TicketSessionsParams, liveById: ReadonlyMap<string, HostedSessionSnapshot>, usedIds: ReadonlySet<string>): TicketSessionLink[] {
  const indexById = new Map(params.index.map((entry) => [entry.claudeSessionId, entry] as const))
  const history = [...(params.issue?.ticket?.history ?? []), ...(params.pullRequest?.ticket?.history ?? [])]
  const seen = new Set<string>()
  const placed: TicketSessionLink[] = []
  const sessions: readonly WorkSession[] = [...(params.issue?.workSessions ?? []), ...(params.pullRequest?.workSessions ?? [])]
  for (const work of sessions) {
    if (usedIds.has(work.sessionId) || seen.has(work.sessionId)) continue
    seen.add(work.sessionId)
    const entry = indexById.get(work.sessionId) ?? null
    const snapshot = liveById.get(work.sessionId) ?? null
    const live = snapshot !== null
    const at = entry?.startedAt ?? work.lastActivityAt
    const state: TicketSessionLink['state'] = live ? 'live' : entry === null ? 'seen' : entry.endedAt !== null ? 'ended' : 'started'
    placed.push({
      key: work.sessionId,
      who: { kind: 'you' },
      phase: phaseAt(Date.parse(at), history),
      state,
      at,
      endedAt: live ? null : (entry?.endedAt ?? null),
      lastActiveAt: latest(entry?.lastActiveAt ?? null, work.lastActivityAt),
      costUsd: live ? (snapshot.usage?.costUsd ?? entry?.costUsd ?? null) : (entry?.costUsd ?? null),
      operatorJoined: false,
      title: work.title,
      open: live ? { kind: 'session', sessionKey: snapshot.sessionKey } : { kind: 'transcript', sessionId: work.sessionId, agentId: null },
    })
  }
  return placed
}

export function ticketSessionsFor(params: TicketSessionsParams): TicketSessions {
  const liveById = new Map<string, HostedSessionSnapshot>()
  for (const snapshot of params.snapshots) {
    if (snapshot.claudeSessionId !== null && isRunningSession(snapshot.phase)) liveById.set(snapshot.claudeSessionId, snapshot)
  }
  const { placed: stage, usedIds } = stageLinks(params, liveById)
  return { links: [...stage, ...manualLinks(params, liveById, usedIds)].sort(compareSessionLinks) }
}
