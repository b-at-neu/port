// `telemetry-consent.json`'s only writer. Every case fails closed: unloaded, unreadable and a failed write all leave sending off.
import { z } from 'zod'
import { createJsonStore } from '@/main/platform/json-store'
import { pathOps } from '@/main/platform/paths'
import type { AppContext } from '@/main/app/context'
import type { ConsentSetResult, Telemetry } from '@/types/telemetry'

const CURRENT_VERSION = 1

const consentSchema = z.strictObject({ version: z.literal(CURRENT_VERSION), enabled: z.boolean(), noticeShown: z.boolean() })

export interface EffectiveConsent {
  readonly readable: boolean
  readonly enabled: boolean
  readonly noticeShown: boolean
}

export function createTelemetryConsent(ctx: Pick<AppContext, 'fs' | 'paths'>, telemetry: Pick<Telemetry, 'setConsent'>) {
  const file = pathOps.join(ctx.paths.userData, 'telemetry-consent.json')
  const store = createJsonStore({
    file,
    version: CURRENT_VERSION,
    schema: consentSchema,
    initial: { version: CURRENT_VERSION, enabled: true, noticeShown: false },
    unreadable: 'reset',
    fs: ctx.fs,
  })

  function effective(): EffectiveConsent {
    if (store.status().kind === 'unreadable') return { readable: false, enabled: false, noticeShown: true }
    const { enabled, noticeShown } = store.value()
    return { readable: true, enabled, noticeShown }
  }

  const ready: Promise<void> = store.load().then(
    () => telemetry.setConsent(effective().enabled),
    () => telemetry.setConsent(false),
  )

  async function set(enabled: boolean): Promise<ConsentSetResult> {
    await ready
    if (!enabled) telemetry.setConsent(false)
    const written = await store.write({ version: CURRENT_VERSION, enabled, noticeShown: true })
    if (!written.ok) {
      return { ok: false, message: enabled ? "Couldn't save your choice." : "Couldn't save your choice. Usage data is off until port restarts." }
    }
    if (enabled) telemetry.setConsent(true)
    return { ok: true }
  }

  return { ready, effective, set }
}
