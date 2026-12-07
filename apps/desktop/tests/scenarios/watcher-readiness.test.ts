// The watcher's registry read outcome rides every snapshot, so "not read yet" and "read, and empty" never look alike.
import { describe, expect, it } from 'vitest'
import type { ReposListResponse } from '@/types/ipc'
import { watcherRig } from '../fixtures/watcher-harness'

const UNREADABLE: ReposListResponse = { ok: false, kind: 'registry-unreadable', message: 'repositories.json is unreadable' }
const HEALTHY: ReposListResponse = { ok: true, repositories: [] }

describe('watcher readiness', () => {
  it('reads unread before any tick', () => {
    const watcher = watcherRig().watch()
    expect(watcher.snapshot().read).toEqual({ kind: 'unread' })
    watcher.stop()
  })

  it('reads read with zero repositories after a refresh over an empty registry', async () => {
    const watcher = watcherRig().watch()
    const snapshot = await watcher.refresh()
    expect(snapshot.read).toEqual({ kind: 'read' })
    expect(snapshot.state.repositories).toEqual([])
    watcher.stop()
  })

  it('reports a failed registry list as registry-failed with its message', async () => {
    const watcher = watcherRig({ repos: { list: () => Promise.resolve(UNREADABLE) } }).watch()
    const snapshot = await watcher.refresh()
    expect(snapshot.read).toEqual({ kind: 'registry-failed', failure: 'registry-unreadable', message: 'repositories.json is unreadable' })
    watcher.stop()
  })

  it('returns to read on an explicit refresh once the registry is healthy', async () => {
    let response: ReposListResponse = UNREADABLE
    const watcher = watcherRig({ repos: { list: () => Promise.resolve(response) } }).watch()
    expect((await watcher.refresh({})).read.kind).toBe('registry-failed')
    response = HEALTHY
    expect((await watcher.refresh({})).read).toEqual({ kind: 'read' })
    watcher.stop()
  })
})
