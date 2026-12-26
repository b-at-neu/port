import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { ipcQueryOptions } from '@/renderer/data/query'
import { connectQueryCache } from '@/renderer/data/subscriptions'
import type { BoardSnapshot } from '@/types/board'
import type { Subscriptions } from '@/types/data'
import type { RepoId } from '@/utils/repos'
import type { ModelReadings } from '@/utils/runtime/models'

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

describe('connectQueryCache model readings', () => {
  it.each([
    { name: 'the same CLI version', cliVersion: '2.1.3', rechecked: false },
    { name: 'a different CLI version', cliVersion: '2.2.0', rechecked: true },
  ])('writes the event into the cache and rechecks the preflight only for $name', ({ cliVersion, rechecked }) => {
    let push: (next: ModelReadings) => void = () => {}
    const subscriptions: Subscriptions = {
      subscribe(event, listener) {
        if (event === 'runtime.modelReadings') push = listener as unknown as (next: ModelReadings) => void
        return () => {}
      },
    }
    const client = new QueryClient()
    const preflight = ipcQueryOptions('runtime.preflight').queryKey
    client.setQueryData(preflight, { version: { raw: '2.1.3', belowMinimum: false } } as never)
    connectQueryCache(client, subscriptions)
    const readings: ModelReadings = { sonnet: { requested: 'sonnet', reported: 'claude-sonnet-4-6', cliVersion, startedAt: '2026-12-01T10:00:00.000Z' } }

    push(readings)

    expect(client.getQueryData(ipcQueryOptions('runtime.modelReadings').queryKey)).toEqual(readings)
    expect(client.getQueryState(preflight)?.isInvalidated).toBe(rechecked)
  })
})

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
