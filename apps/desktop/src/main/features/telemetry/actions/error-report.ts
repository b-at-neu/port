import { defineAction } from '@/main/app/define'
import { CATALOG } from '@/utils/telemetry/catalog'

export const telemetryErrorReport = defineAction({
  name: 'telemetry.errorReport',
  kind: 'mutation',
  input: CATALOG.app_error.properties.pick({ source: true, error_class: true, fingerprint: true, top_frame: true }).strict(),
  run: (ctx, { source, ...error }) => {
    ctx.errorReports.report('renderer', source, error)
  },
})
