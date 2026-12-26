import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { ipcQueryOptions } from '@/renderer/data/query'
import { connectQueryCache } from '@/renderer/data/subscriptions'
import type { BoardSnapshot } from '@/types/board'
import type { Subscriptions } from '@/types/data'
import type { RepoId } from '@/utils/repos'

const REPO = 'acme/widgets' as RepoId

function snapshot(kind: 'app-not-installed' | null): BoardSnapshot {
  const repo = kind === null ? { repoId: REPO, ok: true } : { repoId: REPO, ok: false, reason: 'github-unavailable', kind }
  return { state: { repositories: [repo] }, health: [] } as unknown as BoardSnapshot
}

function connect() {
  let push: (next: BoardSnapshot) => void = () => {}
  const subscriptions: Subscriptions = {
    subscribe(event, listener) {
      if (event === 'board.update') push = listener as unknown as (next: BoardSnapshot) => void
      return () => {}
    },
  }
  const client = new QueryClient()
  const install = ipcQueryOptions('auth.appInstall', { repoId: REPO }).queryKey
  const service = ipcQueryOptions('auth.tokenService').queryKey
  client.setQueryData(install, { kind: 'installed' } as never)
  client.setQueryData(service, { reachable: true, checkedAt: '2026-01-01T00:00:00.000Z' })
  connectQueryCache(client, subscriptions)
  const stale = () => ({ install: client.getQueryState(install)?.isInvalidated, service: client.getQueryState(service)?.isInvalidated })
  return { push: (next: BoardSnapshot) => push(next), stale }
}

describe('connectQueryCache probes', () => {
  it('rechecks the token service on every sweep, the install only on a changed failure', () => {
    const { push, stale } = connect()
    push(snapshot('app-not-installed'))
    push(snapshot('app-not-installed'))
    expect(stale()).toEqual({ install: false, service: true })
  })

  it('rechecks the install once the failure clears', () => {
    const { push, stale } = connect()
    push(snapshot('app-not-installed'))
    push(snapshot(null))
    expect(stale()).toEqual({ install: true, service: true })
  })
})
