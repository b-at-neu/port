import { describe, expect, it } from 'vitest'
import type { QueryLike } from '@/renderer/components/readiness'
import { SEARCH_UNREACHABLE } from '@/renderer/pages/search/copy'
import { searchDependency, searchStateOf } from '@/renderer/pages/search/model'
import type { SearchResult } from '@/types/search'

describe('searchDependency', () => {
  it.each<readonly [string, QueryLike<SearchResult>, object]>([
    ['pending', { data: undefined, status: 'pending' }, { kind: 'pending' }],
    ['rejected', { data: undefined, status: 'error' }, { kind: 'failed', reason: SEARCH_UNREACHABLE }],
    [
      'sessions unavailable',
      { data: { ok: false, kind: 'sessions-unavailable', sessionsKind: 'projects-unreadable', message: 'denied' } as SearchResult, status: 'success' },
      { kind: 'failed', reason: "port couldn't list local sessions, so there is nothing to search: denied" },
    ],
    ['ok', { data: { ok: true } as SearchResult, status: 'success' }, { kind: 'settled' }],
  ])('%s', (_name, query, dependency) => {
    expect(searchDependency(query)).toEqual(dependency)
  })
})

describe('searchStateOf', () => {
  it.each<readonly [string, boolean, Parameters<typeof searchStateOf>[1], boolean, string]>([
    ['not submitted', false, { kind: 'loading' }, false, 'empty'],
    ['submitted and loading', true, { kind: 'loading' }, false, 'loading'],
    ['submitted with no groups', true, { kind: 'ready' }, true, 'empty'],
    ['submitted with groups', true, { kind: 'ready' }, false, 'ready'],
    ['submitted and timed out', true, { kind: 'timeout', reason: 'slow' }, false, 'error'],
  ])('%s', (_name, submitted, readiness, noGroups, state) => {
    expect(searchStateOf(submitted, readiness, noGroups)).toBe(state)
  })
})
