import { z } from 'zod'
import { defineAction } from '@/main/app/define'

export const telemetryConsentSet = defineAction({
  name: 'telemetry.consentSet',
  kind: 'mutation',
  input: z.strictObject({ enabled: z.boolean() }),
  run: (ctx, input) => ctx.stores.telemetryConsent.set(input.enabled),
})
