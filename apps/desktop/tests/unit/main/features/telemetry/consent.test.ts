import { describe, expect, it, vi } from 'vitest'
import { createTelemetryConsent } from '@/main/features/telemetry/consent'
import { createFakePlatform } from '../../../../support/fake-platform'

const FILE = '/test/userData/telemetry-consent.json'

async function setup(options: { failWrites?: boolean; file?: string } = {}) {
  const platform = createFakePlatform()
  if (options.file !== undefined) await platform.fs.writeText(FILE, options.file)
  const fs = options.failWrites === true ? { ...platform.fs, writeJsonAtomic: () => Promise.resolve({ ok: false as const, kind: 'io' as const, message: 'disk full' }) } : platform.fs
  const telemetry = { setConsent: vi.fn() }
  const consent = createTelemetryConsent({ fs, paths: platform.paths }, telemetry)
  return { platform, telemetry, consent }
}

describe('createTelemetryConsent', () => {
  it('treats a missing file as on with the notice still due', async () => {
    const { consent, telemetry } = await setup()
    await consent.ready
    expect(consent.effective()).toEqual({ readable: true, enabled: true, noticeShown: false })
    expect(telemetry.setConsent).toHaveBeenCalledWith(true)
  })

  it('treats a malformed file as off, then rewrites it on the next choice', async () => {
    const { platform, consent, telemetry } = await setup({ file: '{not json' })
    await consent.ready
    expect(consent.effective()).toEqual({ readable: false, enabled: false, noticeShown: true })
    expect(telemetry.setConsent).toHaveBeenCalledWith(false)
    expect(await consent.set(true)).toEqual({ ok: true })
    const stored = await platform.fs.readJson<Record<string, unknown>>(FILE)
    expect(stored.ok && stored.value).toEqual({ version: 1, enabled: true, noticeShown: true })
  })

  it('turns sending off even when the write fails', async () => {
    const { consent, telemetry } = await setup({ failWrites: true })
    await consent.ready
    const result = await consent.set(false)
    expect(telemetry.setConsent).toHaveBeenLastCalledWith(false)
    expect(result.ok).toBe(false)
  })

  it('does not turn sending on when the write fails', async () => {
    const { consent, telemetry } = await setup({ failWrites: true })
    await consent.ready
    telemetry.setConsent.mockClear()
    const result = await consent.set(true)
    expect(telemetry.setConsent).not.toHaveBeenCalled()
    expect(result.ok).toBe(false)
  })

  it('keeps an off choice across a relaunch', async () => {
    const { platform, consent } = await setup()
    await consent.set(false)
    const relaunched = createTelemetryConsent({ fs: platform.fs, paths: platform.paths }, { setConsent: vi.fn() })
    await relaunched.ready
    expect(relaunched.effective()).toEqual({ readable: true, enabled: false, noticeShown: true })
  })
})
