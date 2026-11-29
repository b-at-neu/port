// Per-repository Backlog label filter, persisted in localStorage; a malformed value reads as no filter.
import type { RepoId } from '@/utils/repos'
import type { BacklogLabelFilter } from '@/types/backlog'
import type { KeyValueStorage } from '@/types/storage'
import { activeCount } from '@/renderer/pages/backlog/filter'
import { readIdSet, writeIdSet } from '@/renderer/lib/id-set-storage'

const STORAGE_KEY = 'port.backlogFilters.v1'

type FiltersByRepo = Readonly<Record<string, BacklogLabelFilter>>

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

function readAll(storage: KeyValueStorage): FiltersByRepo {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return {}
    const out: Record<string, BacklogLabelFilter> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null) continue
      const { include, exclude } = value as Record<string, unknown>
      if (isStringArray(include) && isStringArray(exclude)) out[key] = { include, exclude }
    }
    return out
  } catch {
    return {}
  }
}

export function readBacklogFilters(storage: KeyValueStorage = window.localStorage): ReadonlyMap<RepoId, BacklogLabelFilter> {
  return new Map(Object.entries(readAll(storage)) as [RepoId, BacklogLabelFilter][])
}

const COLLAPSED_KEY = 'port.backlogCollapsed.v1'
const COLLAPSED_EPICS_KEY = 'port.backlogCollapsedEpics.v1'
const HIDDEN_REPOS_KEY = 'port.backlogHiddenRepos.v1'

export function readBacklogCollapsed(storage: KeyValueStorage = window.localStorage): ReadonlySet<RepoId> {
  return readIdSet(storage, COLLAPSED_KEY)
}

export function setBacklogCollapsed(repoId: RepoId, collapsed: boolean, storage: KeyValueStorage = window.localStorage): void {
  const next = new Set(readIdSet(storage, COLLAPSED_KEY))
  if (collapsed) next.add(repoId)
  else next.delete(repoId)
  writeIdSet(storage, COLLAPSED_KEY, next)
}

export function readBacklogCollapsedEpics(storage: KeyValueStorage = window.localStorage): ReadonlySet<string> {
  return readIdSet<string>(storage, COLLAPSED_EPICS_KEY)
}

export function setBacklogCollapsedEpic(key: string, collapsed: boolean, storage: KeyValueStorage = window.localStorage): void {
  const next = new Set(readIdSet<string>(storage, COLLAPSED_EPICS_KEY))
  if (collapsed) next.add(key)
  else next.delete(key)
  writeIdSet(storage, COLLAPSED_EPICS_KEY, next)
}

export function readBacklogHiddenRepos(storage: KeyValueStorage = window.localStorage): ReadonlySet<RepoId> {
  return readIdSet(storage, HIDDEN_REPOS_KEY)
}

export function setBacklogHiddenRepos(hidden: ReadonlySet<RepoId>, storage: KeyValueStorage = window.localStorage): void {
  writeIdSet(storage, HIDDEN_REPOS_KEY, hidden)
}

// An empty filter removes the repository's entry.
export function setBacklogFilter(repoId: RepoId, filter: BacklogLabelFilter, storage: KeyValueStorage = window.localStorage): void {
  const others = Object.fromEntries(Object.entries(readAll(storage)).filter(([key]) => key !== repoId))
  const next = activeCount(filter) === 0 ? others : { ...others, [repoId]: filter }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Best-effort only — a full or blocked localStorage loses the filter, never the app.
  }
}
