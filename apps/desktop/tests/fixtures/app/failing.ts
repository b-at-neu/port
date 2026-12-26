// The `failing` and `registry-error` scenarios: typed `ok: false` reads that pass through the real derivation, never a throw.
import { DEFAULT_POLL_POLICY, SOURCE_BASE_INTERVAL_MS } from '@/types/board'
import type { BoardSnapshot, RepositoryHealth } from '@/types/board'
import type { BacklogResponse } from '@/types/backlog'
import type { ReposListResponse } from '@/types/ipc'
import type { SessionScan } from '@/types/sessions'
import type { PipelineFailureKind, PipelineFetch } from '@/types/github'
import type { RepoId } from '@/utils/repos'
import { reconcileRepository } from '@/main/pipeline/board/reconcile'
import { createRefreshMemo, createUnknownStreaks } from '@/main/pipeline/tick/ledger'
import { planTick } from '@/main/pipeline/tick/plan'
import { fixtureBoardSnapshot, gadgetsRepositoryState, notReadyRepositoryState, repositoryHealth, widgetsEntry } from './board'
import { fixtureEmptySessionScan } from './unregistered'
import { GADGETS_ID, WIDGETS_ID } from './repos'

const MINUTE = 60_000
const NETWORK_MESSAGE = 'getaddrinfo ENOTFOUND api.github.com'

function minutesAgo(now: Date, minutes: number): string {
  return new Date(now.getTime() - minutes * MINUTE).toISOString()
}

export const FIXTURE_REGISTRY_ERROR: ReposListResponse = { ok: false, kind: 'registry-malformed', message: 'Unexpected token } in JSON at position 212' }

export function fixtureFailingBacklog(now: Date, repoId: RepoId): BacklogResponse {
  const fetchedAt = now.toISOString()
  if (repoId === WIDGETS_ID) return { ok: false, kind: 'rate-limited', message: 'API rate limit exceeded for user ID 1', fetchedAt }
  return { ok: false, kind: 'network', message: NETWORK_MESSAGE, fetchedAt }
}

export function fixtureFailingSessionScan(now: Date): Extract<SessionScan, { readonly ok: false }> {
  return { ok: false, kind: 'projects-unreadable', message: "EACCES: permission denied, scandir '/home/you/.claude/projects'", scannedAt: now.toISOString() }
}

function widgetsGithubUnavailable(now: Date, kind: PipelineFailureKind = 'network', message: string = NETWORK_MESSAGE) {
  const entry = widgetsEntry()
  const pipelineFetch: PipelineFetch = { ok: false, kind, message, fetchedAt: now.toISOString() }
  return reconcileRepository({
    entry,
    pipelineFetch,
    itemsByNumberFetch: null,
    repoSessions: { agents: [], sessions: [], available: true, freshness: { at: now.toISOString() } },
    worktrees: { ok: true, mainPath: '/home/you/src/widgets', entries: [], subjectsAvailable: true, readAt: now.toISOString() },
    denials: { ok: true, present: false, path: '/home/you/src/widgets/.agents/denials.log', readAt: now.toISOString() },
  })
}

/** The populated board with one repository's read failing the way the GitHub App or token service makes it fail. */
export function fixtureAppFailureBoard(now: Date, kind: 'app-not-installed' | 'service-unreachable' | 'unauthenticated' | 'forbidden'): BoardSnapshot {
  const board = fixtureBoardSnapshot(now)
  // Only the forbidden banner shows the read's message.
  const widgets = widgetsGithubUnavailable(now, kind, kind === 'forbidden' ? 'Your GitHub account needs write access to acme/widgets' : kind)
  const config = widgetsEntry().config
  const nextDecisionAt = new Date(now.getTime() + SOURCE_BASE_INTERVAL_MS.github)
  const decision = planTick({ repository: widgets, unknownStreaks: createUnknownStreaks(), nextDecisionAt, now: () => now, reviewCycleCap: config.reviewCycleCap, startedTasks: [], refreshMemo: createRefreshMemo(), checkDispositions: config.checkDispositions, holdSessionRequired: true })

  return {
    ...board,
    state: { ...board.state, repositories: board.state.repositories.map((repository) => (repository.repoId === WIDGETS_ID ? widgets : repository)) },
    tick: board.tick.map((report) => (report.repoId === WIDGETS_ID ? decision : report)),
  }
}

function widgetsFailingHealth(now: Date): RepositoryHealth {
  const healthy = repositoryHealth(WIDGETS_ID, now)
  const github = { ...healthy.github, lastSuccessAt: minutesAgo(now, 25), consecutiveFailures: 3, lastError: NETWORK_MESSAGE, intervalMs: SOURCE_BASE_INTERVAL_MS.github * 4 }
  return { ...healthy, github }
}

export function fixtureFailingBoard(now: Date): BoardSnapshot {
  const widgets = widgetsGithubUnavailable(now)
  const notReady = notReadyRepositoryState()
  const gadgets = gadgetsRepositoryState(now)
  const widgetsConfig = widgetsEntry().config

  const nextDecisionAt = new Date(now.getTime() + SOURCE_BASE_INTERVAL_MS.github)
  const tickParams = {
    unknownStreaks: createUnknownStreaks(),
    nextDecisionAt,
    now: () => now,
    reviewCycleCap: widgetsConfig.reviewCycleCap,
    startedTasks: [],
    refreshMemo: createRefreshMemo(),
    checkDispositions: widgetsConfig.checkDispositions,
    holdSessionRequired: true,
  }
  const tick = [widgets, notReady, gadgets].map((repository) => planTick({ repository, ...tickParams }))

  return {
    state: { repositories: [widgets, notReady, gadgets], sessions: fixtureEmptySessionScan(now), readAt: now.toISOString() },
    health: [widgetsFailingHealth(now), repositoryHealth(GADGETS_ID, now)],
    policy: DEFAULT_POLL_POLICY,
    tick,
    runStates: { store: { kind: 'unreadable', message: 'Unexpected end of JSON input', path: '/home/you/.config/port/dispatch.json' }, repositories: [], unrecorded: [] },
    nextWakeupAt: nextDecisionAt.toISOString(),
    emittedAt: now.toISOString(),
    dispatch: [],
    autoPlan: [],
    read: { kind: 'read' },
  }
}
