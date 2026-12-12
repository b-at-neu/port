// The Search screen's pure decisions: what its one read waits on, and which page state that makes.
import type { PageStateKind } from '@/renderer/components/page-state'
import { pageStateOf } from '@/renderer/components/readiness'
import type { Dependency, QueryLike, Readiness } from '@/renderer/components/readiness'
import { SEARCH_UNREACHABLE, errorCopy } from '@/renderer/pages/search/copy'
import type { SearchResult } from '@/types/search'

export function searchDependency(query: QueryLike<SearchResult>): Dependency {
  const { data, status } = query
  if (data === undefined) return status === 'error' ? { kind: 'failed', reason: SEARCH_UNREACHABLE } : { kind: 'pending' }
  if (!data.ok) return { kind: 'failed', reason: errorCopy(data.kind, data.kind === 'sessions-unavailable' ? data.message : null) }
  return { kind: 'settled' }
}

/** Nothing submitted is idle, not data: it shows the notices through the empty slot. */
export function searchStateOf(submitted: boolean, readiness: Readiness, noGroups: boolean): PageStateKind {
  return submitted ? pageStateOf(readiness, noGroups) : 'empty'
}
