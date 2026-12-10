import { describe, expect, it, vi } from 'vitest'
import { createUsageSnapshot } from '@/main/features/telemetry/snapshot'
import type { BoardSnapshot } from '@/types/board'
import { createFakePlatform } from '../../../../support/fake-platform'

const MARKER = '/test/userData/telemetry-snapshot.json'
const HOUR = 60 * 60 * 1000
const board = { state: { repositories: [{}, {}] } } as unknown as BoardSnapshot

function service(platform: ReturnType<typeof createFakePlatform>, options: { consent?: boolean; enabled?: boolean } = {}) {
  const track = vi.fn(() => true)
  const ctx = {
    fs: platform.fs,
    paths: platform.paths,
    clock: platform.clock,
    telemetry: { enabled: options.enabled ?? true, track },
    stores: {
      telemetryConsent: { ready: Promise.resolve(), effective: () => ({ readable: true, enabled: options.consent ?? true, noticeShown: true }) },
      pipelineState: { ready: Promise.resolve(), allTickets: () => [] },
      sessionIndex: { list: () => [] },
      usageLedger: { recent: () => [] },
    },
  }
  const snapshot = createUsageSnapshot(ctx as never, { loaded: Promise.resolve() })
  return {
    track,
    tick: async () => {
      snapshot.consider(board)
      await new Promise((resolve) => setTimeout(resolve, 0))
    },
  }
}

describe('createUsageSnapshot', () => {
  it('sends once per day across relaunches', async () => {
    const platform = createFakePlatform()
    const first = service(platform)
    await first.tick()
    platform.clock.advance(HOUR)
    const second = service(platform)
    await second.tick()
    platform.clock.advance(22 * HOUR)
    await second.tick()
    platform.clock.advance(2 * HOUR)
    await second.tick()
    expect(first.track).toHaveBeenCalledTimes(1)
    expect(second.track).toHaveBeenCalledTimes(1)
  })

  it('sends nothing and writes no marker with consent off', async () => {
    const platform = createFakePlatform()
    const off = service(platform, { consent: false })
    await off.tick()
    expect(off.track).not.toHaveBeenCalled()
    expect((await platform.fs.readJson(MARKER)).ok).toBe(false)
  })

  it('does nothing for a no-op telemetry', async () => {
    const platform = createFakePlatform()
    const noop = service(platform, { enabled: false })
    await noop.tick()
    expect(noop.track).not.toHaveBeenCalled()
    expect((await platform.fs.readJson(MARKER)).ok).toBe(false)
  })

  it('skips the send when the marker cannot be written', async () => {
    const platform = createFakePlatform()
    const failing = { ...platform, fs: { ...platform.fs, writeJsonAtomic: () => Promise.resolve({ ok: false as const, kind: 'io' as const, message: 'disk full' }) } }
    const blocked = service(failing as typeof platform)
    await blocked.tick()
    expect(blocked.track).not.toHaveBeenCalled()
  })

  it('treats a malformed marker as never sent and overwrites it', async () => {
    const platform = createFakePlatform()
    await platform.fs.writeText(MARKER, '{not json')
    const recovered = service(platform)
    await recovered.tick()
    expect(recovered.track).toHaveBeenCalledTimes(1)
    const stored = await platform.fs.readJson<{ lastSentAt: string }>(MARKER)
    expect(stored.ok && stored.value.lastSentAt).toBe(platform.clock.now().toISOString())
  })
})
