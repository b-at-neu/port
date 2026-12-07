import type { BoardSnapshot } from '@/types/board'
import type { ReposListResponse } from '@/types/ipc'
import { pageState } from '@/renderer/components/page-state'
import type { PageStateKind } from '@/renderer/components/page-state'

/** The one deadline every screen waits for its dependencies before it reports a timeout. */
export const READ_TIMEOUT_MS = 15_000

export const READ_TIMED_OUT = `The read timed out after ${String(READ_TIMEOUT_MS / 1000)} seconds.`
export const READ_FAILED = 'The read failed.'

export type Dependency = { readonly kind: 'pending' } | { readonly kind: 'failed'; readonly reason: string } | { readonly kind: 'settled' }

export type Readiness =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly reason: string }
  | { readonly kind: 'timeout'; readonly reason: string }
  | { readonly kind: 'ready' }

export interface QueryLike<D> {
  readonly data: D | undefined
  readonly status: 'pending' | 'error' | 'success'
  readonly error?: { readonly message: string } | null
  readonly refetch?: () => unknown
}

const PENDING: Dependency = { kind: 'pending' }
const SETTLED: Dependency = { kind: 'settled' }

/** A failed dependency wins even before the deadline; a pending one times out only once `timedOut`; a late settle turns a timeout back to ready. */
export function readinessOf(deps: readonly Dependency[], timedOut: boolean): Readiness {
  for (const dep of deps) {
    if (dep.kind === 'failed') return { kind: 'error', reason: dep.reason }
  }
  if (deps.some((dep) => dep.kind === 'pending')) return timedOut ? { kind: 'timeout', reason: READ_TIMED_OUT } : { kind: 'loading' }
  return { kind: 'ready' }
}

export function queryDependency<D>(query: QueryLike<D>, rejected?: (message: string) => string): Dependency {
  const state = pageState(query, () => false)
  if (state === 'loading') return PENDING
  if (state === 'error') {
    const message = query.error?.message || READ_FAILED
    return { kind: 'failed', reason: rejected === undefined ? message : rejected(query.error?.message ?? READ_FAILED) }
  }
  return SETTLED
}

/** For `{ ok: false }` read envelopes: a rejected invoke and an unsuccessful result both fail the dependency. */
export function okDependency<D extends { readonly ok: boolean }>(
  query: QueryLike<D>,
  failure: (data: Extract<D, { readonly ok: false }>) => string,
  rejected?: (message: string) => string,
): Dependency {
  const layer = queryDependency(query, rejected)
  if (layer.kind !== 'settled' || query.data === undefined) return layer
  return query.data.ok ? SETTLED : { kind: 'failed', reason: failure(query.data as Extract<D, { readonly ok: false }>) }
}

/** A decoration read: it holds the screen while pending but never fails it. */
export function optionalDependency<D>(query: QueryLike<D>): Dependency {
  return query.data === undefined && query.status !== 'error' ? PENDING : SETTLED
}

export function snapshotDependency(query: QueryLike<BoardSnapshot>): Dependency {
  const layer = queryDependency(query)
  if (layer.kind !== 'settled' || query.data === undefined) return layer
  const { read } = query.data
  if (read.kind === 'unread') return PENDING
  if (read.kind === 'registry-failed') return { kind: 'failed', reason: read.message }
  return SETTLED
}

export function reposListDependency(query: QueryLike<ReposListResponse>): Dependency {
  const layer = queryDependency(query)
  if (layer.kind !== 'settled' || query.data === undefined) return layer
  return query.data.ok ? SETTLED : { kind: 'failed', reason: query.data.message }
}

/** Maps onto the existing `<Page>`/`<PageStates>`; screens pass `readiness.reason` as `errorMessage`. */
export function pageStateOf(readiness: Readiness, isEmpty: boolean): PageStateKind {
  if (readiness.kind === 'loading') return 'loading'
  if (readiness.kind === 'error' || readiness.kind === 'timeout') return 'error'
  return isEmpty ? 'empty' : 'ready'
}
