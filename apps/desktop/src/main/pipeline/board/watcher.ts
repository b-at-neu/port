import type { PipelineState, RefreshOutcome } from '@/types/state'
import type { PipelineView } from '@/types/pipeline-state'

// The only clock in main — one timer, rescheduled to the earliest `nextDueAt`. `schedule.ts` decides *when*; this file is the only place under `src/main/` allowed to name `setTimeout`.
import type { RateLimitInfo } from '@/types/github'
import type { RepoId } from '@/utils/repos'
import type { RepositoryEntry } from '@/utils/repos'
import { DEFAULT_POLL_POLICY, SOURCE_KINDS, initialHealth, isDeferred } from '@/types/board'
import type { BoardSnapshot, RepositoryHealth, SnapshotRead, SourceHealth, SourceKind } from '@/types/board'
import { planTick } from '@/main/pipeline/tick/plan'
import { autoPlanStatusOf } from '@/main/pipeline/tick/auto-plan'

import { isReady } from '@/main/pipeline/board/read'
import { afterFailure, afterSuccess, budgetedIntervalMs, deferredUntil, dueSources, githubSweepGapMs, nextDueAt } from '@/main/pipeline/board/schedule'
import { createGithubPrecheck } from '@/main/pipeline/board/precheck'
import { precheckRepo, refreshBoard, repoRefOf } from '@/main/pipeline/board/issue-half'
import type { WatcherContext } from '@/main/pipeline/context'
import { finishPipelineState, retryMirrors } from '@/main/pipeline/state/finish'
import { readOwnership } from '@/main/repos/ownership'

import type { PipelineWatcher, RefreshRequest, TimerFactory, TimerHandle } from '@/types/state'

const defaultSetTimer: TimerFactory = (callback, ms) => {
  const handle = setTimeout(callback, ms)
  return { clear: () => clearTimeout(handle) }
}

interface WatcherSinks {
  readonly onSnapshot: (snapshot: BoardSnapshot) => void
  /** Fired after `buildSnapshot()` on the timer path and in `refresh()` — never in `republish()`, so a dispatch pass never re-triggers itself off its own state change. */
  readonly onTick?: (snapshot: BoardSnapshot) => void
  readonly setTimer?: TimerFactory
}

function isForced(request: RefreshRequest | undefined, kind: SourceKind, repoId?: RepoId): boolean {
  if (request === undefined) return false
  if (request.source !== undefined && request.source !== kind) return false
  if (request.repoId !== undefined && repoId !== undefined && request.repoId !== repoId) return false
  return true
}

export function createPipelineWatcher(ctx: WatcherContext, sinks: WatcherSinks): PipelineWatcher {
  const now = ctx.clock.now
  const setTimer = sinks.setTimer ?? defaultSetTimer
  // `ctx.live` is read at call time only: the watcher is built before the services it reads exist.
  const precheck = createGithubPrecheck({
    engine: {
      precheckGithub: async (target) => {
        const entry = repositories.filter(isReady).find((candidate) => candidate.id === target.repoId)
        return entry === undefined ? ctx.live.engine.precheckGithub(target) : precheckRepo(ctx, entry, target)
      },
    },
    now,
  })
  const store = ctx.stores.pipelineState
  const mirrorRetries = new Map<string, number>()
  const githubCost = new Map<RepoId, number>()
  const githubRateLimit = new Map<RepoId, RateLimitInfo>()
  let projections: Promise<unknown> = Promise.resolve()
  const health = new Map<RepoId, RepositoryHealth>()
  let sessionsHealth: SourceHealth = initialHealth('sessions')
  const inFlight = new Set<string>()
  const active = new Map<string, Promise<void>>()
  const queued = new Map<string, Promise<void>>()
  let repositories: readonly RepositoryEntry[] = []
  let hasListedRepositories = false
  let stopped = false
  let timer: TimerHandle | null = null
  const runStatesOf = (repoIds: readonly RepoId[]) => ctx.stores.runStates.snapshot(repoIds)
  let read: SnapshotRead = { kind: 'unread' }
  let latest: BoardSnapshot = {
    read,
    state: {
      repositories: [],
      sessions: { ok: true, sessions: [], agents: [], unattributed: 0, unresolved: [], unreadable: [], scannedProjects: 0, scanMs: 0, scannedAt: now().toISOString() },
      readAt: now().toISOString(),
    },
    health: [],
    policy: DEFAULT_POLL_POLICY,
    tick: [],
    runStates: runStatesOf(repositories.map((entry) => entry.id)),
    nextWakeupAt: null,
    emittedAt: now().toISOString(),
    dispatch: [],
    autoPlan: [],
  }

  const autoPlanOf = (tick: BoardSnapshot['tick'], dispatch: BoardSnapshot['dispatch']): BoardSnapshot['autoPlan'] => autoPlanStatusOf(tick, dispatch, (repoId) => ctx.live.autoPlanner.refused(repoId))

  function ensureHealth(repoId: RepoId): RepositoryHealth {
    const existing = health.get(repoId)
    if (existing) return existing
    const created: RepositoryHealth = { repoId, github: initialHealth('github'), sessions: sessionsHealth, worktrees: initialHealth('worktrees'), denials: initialHealth('denials') }
    health.set(repoId, created)
    return created
  }

  /** Shared by `scheduleNext()`'s `setTimeout` delay and `buildSnapshot()`'s `nextWakeupAt`, so the UI never announces a wakeup this watcher did not actually schedule. */
  function earliestDueAt(): Date {
    const readyEntries = repositories.filter(isReady)
    const candidates = [nextDueAt(sessionsHealth, now()).getTime()]
    for (const entry of readyEntries) {
      const h = ensureHealth(entry.id)
      candidates.push(nextDueAt(h.github, now()).getTime(), nextDueAt(h.worktrees, now()).getTime(), nextDueAt(h.denials, now()).getTime())
      const precheckAt = precheck.nextDueAt(entry.id, h.github, sweepGapMs(entry.id))
      if (precheckAt !== null) candidates.push(precheckAt.getTime())
    }
    return new Date(Math.min(...candidates))
  }

  /** Serialized, so two overlapping refreshes never project the board out of order. A failed projection keeps the last good board and resolves `null`, so the next tick is still scheduled. */
  function buildSnapshot(): Promise<BoardSnapshot | null> {
    const built = projections.then(composeSnapshot)
    projections = built.catch(() => undefined)
    return built
  }

  async function composeSnapshot(): Promise<BoardSnapshot | null> {
    const entries = repositories
    await store.ready
    const views: Record<string, PipelineView> = {}
    for (const entry of entries.filter(isReady)) views[entry.id] = await viewFor(entry)
    let state: PipelineState
    try {
      state = await ctx.live.engine.project({ repositories: entries, views })
    } catch (error) {
      console.error('[watcher] projection failed', error)
      return null
    }
    await seedUnseeded(state, views)
    retryFailedMirrors(entries, views)
    return assembleSnapshot(state)
  }

  /** A repository the terminal cockpit owns is shown from its labels and its stored record is dropped, so a later take-over reseeds from the labels as the terminal left them. */
  async function viewFor(entry: Extract<RepositoryEntry, { status: 'ready' }>): Promise<PipelineView> {
    const ownership = await readOwnership(ctx, { repoRoot: entry.path, repo: entry.config.repo })
    if (ownership.kind !== 'terminal') return store.view(entry.id)
    await store.unseed(entry.id)
    return { kind: 'labels' }
  }

  /** One pass per projection over the repositories the store holds; a failure is already recorded on the item, so it is only logged here. */
  function retryFailedMirrors(entries: readonly RepositoryEntry[], views: Readonly<Record<string, PipelineView>>): void {
    for (const entry of entries.filter(isReady)) {
      const key = `${entry.id}:mirror`
      if (views[entry.id]?.kind !== 'store' || inFlight.has(key)) continue
      inFlight.add(key)
      retryMirrors(ctx, entry, ctx.paths.userData, mirrorRetries)
        .catch((error: unknown) => console.error('[watcher] mirror retry failed', error))
        .finally(() => inFlight.delete(key))
    }
  }

  /** Seeding sees the same items the board just showed, so no ticket changes stage. */
  async function seedUnseeded(state: PipelineState, views: Readonly<Record<string, PipelineView>>): Promise<void> {
    for (const repository of state.repositories) {
      if (!repository.ok || views[repository.repoId]?.kind !== 'unseeded') continue
      await store.seed(repository.repoId, repository)
    }
  }

  function assembleSnapshot(state: PipelineState): BoardSnapshot {
    const readyEntries = repositories.filter(isReady)
    const healthList = readyEntries.map((entry) => {
      const h = ensureHealth(entry.id)
      return { ...h, sessions: sessionsHealth }
    })
    // One TickReport per ready repository, over the same PipelineState above, never a second poll or cadence.
    const readyIds = new Set(readyEntries.map((entry) => entry.id))
    // Read from config, never hardcoded; a miss here is a defect, not a runtime case.
    const cycleCapByRepo = new Map(readyEntries.map((entry) => [entry.id, entry.config.reviewCycleCap]))
    const checkDispositionsByRepo = new Map(readyEntries.map((entry) => [entry.id, entry.config.checkDispositions]))
    const tick = state.repositories
      .filter((repository) => readyIds.has(repository.repoId))
      .map((repository) => {
        const reviewCycleCap = cycleCapByRepo.get(repository.repoId)
        if (reviewCycleCap === undefined) throw new Error(`no reviewCycleCap for ready repository ${String(repository.repoId)}`)
        const checkDispositions = checkDispositionsByRepo.get(repository.repoId)
        if (checkDispositions === undefined) throw new Error(`no checkDispositions for ready repository ${String(repository.repoId)}`)
        return planTick({
          repository,
          runsOf: ctx.stores.runs.runsOf,
          unknownStreaks: ctx.live.memos.unknownStreaks,
          nextDecisionAt: nextDueAt(ensureHealth(repository.repoId).github, now()),
          now,
          reviewCycleCap,
          startedTasks: ctx.live.dispatcher.liveStages(repository.repoId),
          refreshMemo: ctx.live.memos.refreshMemo,
          rerunMemo: ctx.live.memos.rerunMemo,
          stackLinkMemo: ctx.live.memos.stackLinkMemo,
          checkDispositions,
          holdSessionRequired: ctx.live.dispatcher.holdsSessionRequired(repository.repoId),
          stageLiveness: ctx.live.dispatcher.stageLiveness(repository.repoId),
          endedStages: ctx.live.dispatcher.endedStages(repository.repoId),
          forceDispatch: ctx.live.memos.forceDispatch,
          stackApprovals: ctx.live.memos.stackApprovals,
        })
      })

    // Keyed by the issues the board lists, never by candidacy: a ticket that is planning again keeps its approval. A read that lists no issue prunes nothing.
    for (const repository of state.repositories) {
      if (!repository.ok || !readyIds.has(repository.repoId)) continue
      const issues = new Set(repository.items.filter((item) => item.kind === 'issue').map((item) => item.number))
      if (issues.size > 0) void ctx.live.memos.stackApprovals.prune(repository.repoId, issues)
    }

    const nextWakeupAt = stopped ? null : earliestDueAt().toISOString()
    const dispatch = ctx.live.dispatcher.status()
    latest = {
      read,
      state,
      health: healthList,
      policy: DEFAULT_POLL_POLICY,
      tick,
      runStates: runStatesOf(repositories.map((entry) => entry.id)),
      nextWakeupAt,
      emittedAt: now().toISOString(),
      dispatch,
      autoPlan: autoPlanOf(tick, dispatch),
    }
    return latest
  }

  /** The latest successful poll cost of every ready repository — the entry just written included. */
  function githubCosts(): readonly number[] {
    return repositories.filter(isReady).flatMap((entry) => {
      const cost = githubCost.get(entry.id)
      return cost === undefined ? [] : [cost]
    })
  }

  function sweepGapMs(repoId: RepoId): number {
    return githubSweepGapMs({ costs: githubCosts(), rateLimit: githubRateLimit.get(repoId), now: now() })
  }

  function track(key: string, read: Promise<void>): Promise<void> {
    const tracked = read.finally(() => {
      if (active.get(key) === tracked) active.delete(key)
    })
    active.set(key, tracked)
    return tracked
  }

  /** A forced read that finds one in flight waits for one follow-up read, shared by every forced request meanwhile; an unforced one just skips. */
  function runRepoSource(entry: Extract<RepositoryEntry, { status: 'ready' }>, kind: 'github' | 'worktrees' | 'denials', forced: boolean): Promise<void> {
    const key = `${entry.id}:${kind}`
    const outstanding = active.get(key)
    if (outstanding === undefined) return track(key, readRepoSource(entry, kind))
    if (!forced) return Promise.resolve()
    const waiting = queued.get(key)
    if (waiting !== undefined) return waiting
    const followUp = outstanding
      .catch(() => undefined)
      .then(() => {
        queued.delete(key)
        return track(key, readRepoSource(entry, kind))
      })
    queued.set(key, followUp)
    return followUp
  }

  async function readRepoSource(entry: Extract<RepositoryEntry, { status: 'ready' }>, kind: 'github' | 'worktrees' | 'denials'): Promise<void> {
    let outcome: RefreshOutcome
    if (kind === 'worktrees') {
      outcome = await ctx.live.engine.refreshWorktrees({ repoId: entry.id, repoRoot: entry.path, ticketPrefix: entry.config.ticketPrefix })
    } else if (kind === 'denials') {
      outcome = await ctx.live.engine.refreshDenials({ repoId: entry.id, repoRoot: entry.path })
    } else {
      const startedAt = now().toISOString()
      outcome = await refreshBoard(ctx, entry, store.tracked(entry.id))
      precheck.settled(entry.id, startedAt, outcome.ok)
      if (outcome.closed !== undefined && outcome.closed.length > 0) await finishPipelineState(ctx, entry, { closed: outcome.closed, merged: outcome.merged ?? [], closedPulls: outcome.closedPulls ?? [] }, ctx.paths.userData)
    }
    const current = ensureHealth(entry.id)
    const previous = current[kind]
    let updated: SourceHealth
    if (outcome.ok) {
      updated = afterSuccess(previous, kind, now())
      if (kind === 'github') {
        if (outcome.rateLimit) githubCost.set(entry.id, outcome.rateLimit.cost)
        if (outcome.rateLimit) githubRateLimit.set(entry.id, outcome.rateLimit)
        if (outcome.rateLimit) updated = { ...updated, intervalMs: budgetedIntervalMs({ costs: githubCosts(), rateLimit: outcome.rateLimit, now: now() }) }
        // A known reset instant always beats a doubled guess, even on a success whose own window reports low headroom.
        const defer = deferredUntil(outcome.rateLimit ?? null, null)
        if (defer !== null) updated = { ...updated, deferredUntil: defer }
      }
    } else {
      updated = afterFailure(previous, kind, now(), outcome.error ?? 'unknown error', kind === 'github' ? deferredUntil(outcome.rateLimit ?? null, outcome.failureKind ?? null) : null)
    }
    health.set(entry.id, { ...current, [kind]: updated })
  }

  async function runSessions(readyEntries: readonly Extract<RepositoryEntry, { status: 'ready' }>[]): Promise<void> {
    const key = 'sessions'
    if (inFlight.has(key)) return
    inFlight.add(key)
    try {
      const outcome = await ctx.live.engine.refreshSessions({ repos: readyEntries.map((entry) => ({ id: entry.id, root: entry.path, ticketPrefix: entry.config.ticketPrefix })) })
      sessionsHealth = outcome.ok ? afterSuccess(sessionsHealth, 'sessions', now()) : afterFailure(sessionsHealth, 'sessions', now(), outcome.error ?? 'unknown error')
    } finally {
      inFlight.delete(key)
    }
  }

  function isDue(kind: SourceKind, repoId?: RepoId): boolean {
    const h = kind === 'sessions' ? sessionsHealth : repoId !== undefined ? ensureHealth(repoId)[kind] : sessionsHealth
    return nextDueAt(h, now()).getTime() <= now().getTime()
  }

  async function tick(request?: RefreshRequest): Promise<void> {
    if (stopped) return

    const currentReady = repositories.filter(isReady)
    const githubWillRun = currentReady.some((entry) => isDue('github', entry.id) || isForced(request, 'github', entry.id))
    // An explicit github-scoped refresh bypasses the list cache, so a manual refresh always re-reads config.
    const explicit = request !== undefined && (request.source === undefined || request.source === 'github')
    if (!hasListedRepositories || githubWillRun || explicit) {
      const listed = await ctx.repos.list({ fresh: explicit })
      repositories = listed.ok ? listed.repositories : []
      read = listed.ok ? { kind: 'read' } : { kind: 'registry-failed', failure: listed.kind, message: listed.message }
      hasListedRepositories = true
    }

    const readyEntries = repositories.filter(isReady)

    if (isDue('sessions') || isForced(request, 'sessions')) {
      await runSessions(readyEntries)
    }

    for (const entry of readyEntries) {
      // `dueSources` sorts github last, so a cheap local read due the same tick never waits behind it.
      const entryHealth = ensureHealth(entry.id)
      const toRun = new Set<SourceKind>(dueSources(entryHealth, now()))
      for (const kind of SOURCE_KINDS) {
        if (kind === 'sessions' || !isForced(request, kind, entry.id)) continue
        if (kind === 'github' && isDeferred(entryHealth.github, now())) continue
        toRun.add(kind)
      }
      if (!toRun.has('github')) {
        await precheck.run({ repoId: entry.id, repo: repoRefOf(entry) }, entryHealth.github)
        if (precheck.wantsSweep(entry.id, ensureHealth(entry.id).github, sweepGapMs(entry.id))) toRun.add('github')
      }
      const ordered = [...toRun].filter((kind) => kind !== 'sessions').sort((a, b) => (a === 'github' ? 1 : b === 'github' ? -1 : 0))
      for (const kind of ordered) {
        await runRepoSource(entry, kind, isForced(request, kind, entry.id))
      }
    }
  }

  function scheduleNext(): void {
    if (stopped) return
    if (timer !== null) timer.clear()
    const delay = Math.max(0, earliestDueAt().getTime() - now().getTime())
    timer = setTimer(() => {
      void tick()
        .then(buildSnapshot)
        .then((snap) => {
          if (snap !== null) {
            sinks.onSnapshot(snap)
            sinks.onTick?.(snap)
          }
          scheduleNext()
        })
    }, delay)
  }

  scheduleNext()

  return {
    async refresh(request?: RefreshRequest): Promise<BoardSnapshot> {
      if (stopped) return latest
      await tick(request)
      const snap = await buildSnapshot()
      if (snap !== null) {
        sinks.onSnapshot(snap)
        sinks.onTick?.(snap)
      }
      scheduleNext()
      return snap ?? latest
    },
    snapshot(): BoardSnapshot {
      return latest
    },
    stop(): void {
      stopped = true
      if (timer !== null) timer.clear()
      timer = null
      // The honest rendering of "no wakeup scheduled" — applied to the cached snapshot directly, since a stopped watcher never rebuilds one.
      latest = { ...latest, nextWakeupAt: null }
    },
    republish(): void {
      if (stopped) return
      const dispatch = ctx.live.dispatcher.status()
      latest = { ...latest, dispatch, autoPlan: autoPlanOf(latest.tick, dispatch), emittedAt: now().toISOString() }
      sinks.onSnapshot(latest)
    },
  }
}
