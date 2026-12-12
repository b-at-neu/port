import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { SCREENS } from '@/utils/telemetry/properties'

export const telemetryScreenViewed = defineAction({
  name: 'telemetry.screenViewed',
  kind: 'mutation',
  input: z.strictObject({ screen: z.enum(SCREENS) }),
  run: (ctx, input) => {
    ctx.telemetry.track('screen_viewed', input)
  },
})
