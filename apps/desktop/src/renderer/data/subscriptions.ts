// The renderer's one caller of a `window.port.on*` push listener (#316) —
// `main.ts` (board), `session/controller.ts` and `permission/controller.ts`
// all subscribe through this module instead of the bridge directly, so a
// pushed event is attached once no matter how many screens care about it.
import type { QueryClient } from '@tanstack/react-query'
import type { ReposListResponse } from '@/types/ipc'
import type { BoardSnapshot } from '@/types/board'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { RuntimePreflight } from '@/types/runtime'
import type { RepoId } from '@/utils/repos'
import { sameCliVersion, type ModelReadings } from '@/utils/runtime/models'
import type { EventListener, SubscribableEvent, SubscriptionBridge, Subscriptions } from '@/types/data'
import { ipcQueryOptions } from '@/renderer/data/query'
import { invoke } from '@/renderer/data/invoke'
import { connectTranscriptCache } from '@/renderer/data/transcript'

/** Attaches one bridge listener per event, lazily — the first `subscribe`
 *  call for an event attaches it, and detaching the last subscriber removes
 *  it, so an event nobody is currently watching costs nothing. */
export function createSubscriptions(bridge: SubscriptionBridge = window.port): Subscriptions {
  const fanouts = new Map<SubscribableEvent, Set<EventListener<never>>>()
  const detachers = new Map<SubscribableEvent, () => void>()

  function ensureAttached<E extends SubscribableEvent>(event: E): void {
    if (detachers.has(event)) return
    const detach = bridge.on(event, (payload) => {
      for (const listener of fanouts.get(event) ?? []) (listener as EventListener<E>)(payload)
    })
    detachers.set(event, detach)
  }

  function detachIfIdle(event: SubscribableEvent): void {
    const set = fanouts.get(event)
    if (set !== undefined && set.size > 0) return
    detachers.get(event)?.()
    detachers.delete(event)
    fanouts.delete(event)
  }

  return {
    subscribe(event, listener) {
      ensureAttached(event)
      let set = fanouts.get(event)
      if (set === undefined) {
        set = new Set()
        fanouts.set(event, set)
      }
      set.add(listener)
      return () => {
        set.delete(listener)
        detachIfIdle(event)
      }
    },
  }
}

let shared: Subscriptions | null = null

/** The one app-wide instance — `main.ts`, `session/controller.ts` and
 *  `permission/controller.ts` all subscribe through this, never through a
 *  `createSubscriptions()` call of their own, so an event neither of them is
 *  first to need still attaches only once. Lazy, the same `themeStore()`
 *  idiom, so importing this module never touches `window` by itself. */
export function sharedSubscriptions(): Subscriptions {
  shared ??= createSubscriptions()
  return shared
}

/** Feeds `session.status` into the `session.list` cache so the
 *  sidebar's own session list stays live without polling. Upserts by
 *  `sessionKey` only while the cache already holds an entry and nothing is
 *  mid-fetch — a push landing before the first `session.list` read, or
 *  mid-fetch, invalidates instead, so a race can never drop or stale-patch
 *  the eventual real list. */
function connectSessionListCache(client: QueryClient, subscriptions: Subscriptions): () => void {
  const key = ipcQueryOptions('session.list').queryKey
  const indexKey = ipcQueryOptions('session.index').queryKey
  return subscriptions.subscribe('session.status', (snapshot: HostedSessionSnapshot) => {
    if (snapshot.phase === 'ended') void client.invalidateQueries({ queryKey: indexKey })
    const state = client.getQueryState(key)
    if (state === undefined || state.fetchStatus === 'fetching') {
      void client.invalidateQueries({ queryKey: key })
      return
    }
    const existing = client.getQueryData<readonly HostedSessionSnapshot[]>(key)
    if (existing === undefined) {
      void client.invalidateQueries({ queryKey: key })
      return
    }
    const found = existing.some((entry) => entry.sessionKey === snapshot.sessionKey)
    const next = found ? existing.map((entry) => (entry.sessionKey === snapshot.sessionKey ? snapshot : entry)) : [...existing, snapshot]
    client.setQueryData(key, next)
  })
}

// One-directional on purpose: a repository that fails its own read must never trigger a loop.
function reposListIsStale(client: QueryClient, snapshot: BoardSnapshot): boolean {
  const cached = client.getQueryData<ReposListResponse>(ipcQueryOptions('repos.list').queryKey)
  if (cached === undefined || !cached.ok) return false
  const ready = new Set(cached.repositories.filter((entry) => 'config' in entry).map((entry) => entry.id))
  return snapshot.state.repositories.some((repo) => repo.ok && !ready.has(repo.repoId))
}

function unavailableKinds(snapshot: BoardSnapshot): ReadonlyMap<RepoId, string | null> {
  return new Map(snapshot.state.repositories.map((repo) => [repo.repoId, !repo.ok && repo.reason === 'github-unavailable' ? repo.kind : null]))
}

/** The on-demand probes clear on the next sweep. The install probe mints a token, so it refetches only when that repository's failure changes. */
function refreshProbes(client: QueryClient, previous: BoardSnapshot | undefined, next: BoardSnapshot): void {
  void client.invalidateQueries({ queryKey: ipcQueryOptions('auth.tokenService').queryKey })
  if (previous === undefined) return
  const before = unavailableKinds(previous)
  for (const [repoId, kind] of unavailableKinds(next)) {
    if (before.has(repoId) && before.get(repoId) !== kind) void client.invalidateQueries({ queryKey: ipcQueryOptions('auth.appInstall', { repoId }).queryKey })
  }
}

/** A CLI that updated itself shows up first in a session's reading, so a differing version rechecks the preflight. */
function connectModelReadingsCache(client: QueryClient, subscriptions: Subscriptions): () => void {
  const key = ipcQueryOptions('runtime.modelReadings').queryKey
  const preflightKey = ipcQueryOptions('runtime.preflight').queryKey
  return subscriptions.subscribe('runtime.modelReadings', (readings) => {
    const previous = client.getQueryData<ModelReadings>(key)
    void client.cancelQueries({ queryKey: key })
    client.setQueryData(key, readings)
    const installed = client.getQueryData<RuntimePreflight>(preflightKey)?.version?.raw ?? null
    if (installed === null) return
    const pushed = (['opus', 'sonnet', 'haiku'] as const).flatMap((family) => {
      const reading = readings[family]
      return reading === undefined || reading.startedAt === previous?.[family]?.startedAt ? [] : [reading]
    })
    if (pushed.some((reading) => !sameCliVersion(reading.cliVersion, installed))) void client.invalidateQueries({ queryKey: preflightKey })
  })
}

export function connectQueryCache(client: QueryClient, subscriptions: Subscriptions = sharedSubscriptions()): () => void {
  const key = ipcQueryOptions('board.snapshot').queryKey
  const detachBoard = subscriptions.subscribe('board.update', (snapshot) => {
    void client.cancelQueries({ queryKey: key })
    refreshProbes(client, client.getQueryData<BoardSnapshot>(key), snapshot)
    client.setQueryData(key, snapshot)
    if (reposListIsStale(client, snapshot)) void client.invalidateQueries({ queryKey: ipcQueryOptions('repos.list').queryKey })
  })
  const detachSessions = connectSessionListCache(client, subscriptions)
  const detachModelReadings = connectModelReadingsCache(client, subscriptions)
  const detachTranscripts = connectTranscriptCache(client, subscriptions, invoke)
  return () => {
    detachModelReadings()
    detachBoard()
    detachSessions()
    detachTranscripts()
  }
}
