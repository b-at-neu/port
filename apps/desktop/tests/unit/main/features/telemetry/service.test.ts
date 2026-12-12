import { describe, expect, it, vi } from 'vitest'
import { loadInstallId } from '@/main/features/telemetry/install-id'
import { createTelemetry } from '@/main/features/telemetry/service'
import type { TelemetrySink } from '@/types/telemetry'
import { createFakePlatform } from '../../../../support/fake-platform'
import { FIXED_DEVICE, FIXED_INSTALL_ID } from '../../../../support/telemetry'

const COMMON_KEYS = ['app_version', 'channel', 'cpu_arch', 'electron_version', 'install_id', 'os_family', 'os_version']
const FILE = '/test/userData/install-id.json'

function recordingSink() {
  const captured: { distinctId: string; event: string; properties: Record<string, unknown> }[] = []
  const shutdown = vi.fn(() => Promise.resolve())
  const sink: TelemetrySink = {
    capture: (distinctId, event, properties) => {
      captured.push({ distinctId, event, properties })
    },
    shutdown,
  }
  return { sink, captured, shutdown }
}

const identity = () => Promise.resolve(FIXED_INSTALL_ID)

describe('createTelemetry', () => {
  it('sends a valid event with every common property once the identity resolves', async () => {
    const { sink, captured } = recordingSink()
    const telemetry = createTelemetry({ sink, device: FIXED_DEVICE, identity })
    telemetry.setConsent(true)
    expect(telemetry.track('stage_started', { stage: 'impl', review_cycle: 0 })).toBe(true)
    await telemetry.shutdown()
    expect(captured).toHaveLength(1)
    expect(captured[0]?.distinctId).toBe(FIXED_INSTALL_ID)
    expect(Object.keys(captured[0]?.properties ?? {}).sort()).toEqual([...COMMON_KEYS, 'review_cycle', 'stage'].sort())
    expect(captured[0]?.properties['app_version']).toBe(FIXED_DEVICE.app_version)
  })

  it.each([
    { name: 'an extra key', props: { stage: 'impl', review_cycle: 0, message: 'hi' } },
    { name: 'a negative count', props: { stage: 'impl', review_cycle: -1 } },
  ])('rejects $name and sends nothing', async ({ props }) => {
    const { sink, captured } = recordingSink()
    const telemetry = createTelemetry({ sink, device: FIXED_DEVICE, identity })
    expect(telemetry.track('stage_started', props as never)).toBe(false)
    await telemetry.shutdown()
    expect(captured).toEqual([])
  })

  it('with no sink validates but never loads an identity', async () => {
    const platform = createFakePlatform()
    const load = vi.fn(() => loadInstallId(platform, () => FIXED_INSTALL_ID))
    const telemetry = createTelemetry({ sink: null, device: FIXED_DEVICE, identity: load })
    expect(telemetry.enabled).toBe(false)
    expect(telemetry.track('stage_started', { stage: 'impl', review_cycle: 0 })).toBe(true)
    expect(telemetry.track('stage_started', { stage: 'nope' } as never)).toBe(false)
    await telemetry.shutdown()
    expect(load).not.toHaveBeenCalled()
    expect(await platform.fs.exists(FILE)).toBe(false)
  })

  it('with no device properties sends nothing', async () => {
    const { sink, captured } = recordingSink()
    const telemetry = createTelemetry({ sink, device: null, identity })
    expect(telemetry.track('first_launch', {})).toBe(true)
    await telemetry.shutdown()
    expect(captured).toEqual([])
  })

  it('sends nothing when the identity is unavailable', async () => {
    const { sink, captured } = recordingSink()
    const telemetry = createTelemetry({ sink, device: FIXED_DEVICE, identity: () => Promise.resolve(null) })
    telemetry.setConsent(true)
    telemetry.track('first_launch', {})
    await telemetry.shutdown()
    telemetry.track('first_launch', {})
    expect(captured).toEqual([])
  })

  it('drops an event tracked after shutdown', async () => {
    const { sink, captured, shutdown } = recordingSink()
    const telemetry = createTelemetry({ sink, device: FIXED_DEVICE, identity })
    await telemetry.shutdown()
    expect(telemetry.track('first_launch', {})).toBe(false)
    expect(captured).toEqual([])
    expect(shutdown).toHaveBeenCalledTimes(1)
    await telemetry.shutdown()
    expect(shutdown).toHaveBeenCalledTimes(1)
  })

  it('never throws when the sink does', async () => {
    const sink: TelemetrySink = {
      capture: () => {
        throw new Error('boom')
      },
      shutdown: () => Promise.reject(new Error('boom')),
    }
    const telemetry = createTelemetry({ sink, device: FIXED_DEVICE, identity })
    telemetry.setConsent(true)
    expect(telemetry.track('first_launch', {})).toBe(true)
    await telemetry.shutdown()
    expect(telemetry.track('first_launch', {})).toBe(false)
  })
})

describe('consent', () => {
  const event = { stage: 'impl', review_cycle: 0 } as const

  it('queues before any choice without resolving an identity', async () => {
    const { sink, captured } = recordingSink()
    const load = vi.fn(identity)
    const telemetry = createTelemetry({ sink, device: FIXED_DEVICE, identity: load })
    expect(telemetry.track('stage_started', event)).toBe(true)
    await telemetry.shutdown()
    expect(captured).toEqual([])
    expect(load).not.toHaveBeenCalled()
  })

  it('sends a queued event once when consent turns on', async () => {
    const { sink, captured } = recordingSink()
    const telemetry = createTelemetry({ sink, device: FIXED_DEVICE, identity })
    telemetry.track('stage_started', event)
    telemetry.setConsent(true)
    await telemetry.shutdown()
    expect(captured).toHaveLength(1)
  })

  it('drops what was queued before an off, even after turning back on', async () => {
    const { sink, captured } = recordingSink()
    const telemetry = createTelemetry({ sink, device: FIXED_DEVICE, identity })
    telemetry.track('stage_started', event)
    telemetry.setConsent(false)
    telemetry.setConsent(true)
    await telemetry.shutdown()
    expect(captured).toEqual([])
  })

  it('accepts and drops events once turned off', async () => {
    const { sink, captured } = recordingSink()
    const telemetry = createTelemetry({ sink, device: FIXED_DEVICE, identity })
    telemetry.setConsent(true)
    telemetry.setConsent(false)
    expect(telemetry.track('stage_started', event)).toBe(true)
    await telemetry.shutdown()
    expect(captured).toEqual([])
  })

  it('never creates install-id.json while off', async () => {
    const platform = createFakePlatform()
    const { sink } = recordingSink()
    const telemetry = createTelemetry({ sink, device: FIXED_DEVICE, identity: () => loadInstallId(platform, () => FIXED_INSTALL_ID) })
    telemetry.setConsent(false)
    telemetry.track('stage_started', event)
    await telemetry.shutdown()
    expect(await platform.fs.exists(FILE)).toBe(false)
  })
})

describe('loadInstallId', () => {
  it('is stable across loads and stores only a UUID', async () => {
    const platform = createFakePlatform()
    const first = await loadInstallId(platform, () => FIXED_INSTALL_ID)
    const second = await loadInstallId(platform, () => '00000000-0000-4000-8000-000000000000')
    expect(second).toBe(first)
    const stored = await platform.fs.readJson<Record<string, unknown>>(FILE)
    expect(stored.ok && Object.keys(stored.value).sort()).toEqual(['installId', 'version'])
    expect(stored.ok && stored.value['installId']).toBe(FIXED_INSTALL_ID)
  })

  it('returns null and leaves a malformed file untouched', async () => {
    const platform = createFakePlatform()
    await platform.fs.writeText(FILE, '{not json')
    expect(await loadInstallId(platform, () => FIXED_INSTALL_ID)).toBeNull()
    const text = await platform.fs.readText(FILE)
    expect(text.ok && text.value).toBe('{not json')
  })
})
