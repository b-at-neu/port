import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'
import { peekInstallId } from '@/main/features/telemetry/install-id'
import type { TelemetryState } from '@/types/telemetry'

export const telemetryState = defineAction({
  name: 'telemetry.state',
  kind: 'query',
  input: noInput,
  run: async (ctx): Promise<TelemetryState> => {
    await ctx.stores.telemetryConsent.ready
    const { readable, enabled, noticeShown } = ctx.stores.telemetryConsent.effective()
    const docs = `https://github.com/${__PORT_RELEASE_REPO__}/blob/main/docs`
    return {
      sends: ctx.telemetry.enabled,
      enabled,
      readable,
      noticeDue: ctx.telemetry.enabled && readable && !noticeShown,
      installId: await peekInstallId(ctx),
      privacyUrl: `${docs}/PRIVACY.md`,
      termsUrl: `${docs}/TERMS.md`,
    }
  },
})
