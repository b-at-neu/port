// A real telemetry service over an in-memory sink, so scenario tests go through the real validation.
import { createTelemetry } from '@/main/features/telemetry/service'
import type { DeviceProperties, Telemetry, TelemetryEvent } from '@/types/telemetry'

export const FIXED_INSTALL_ID = '6f1c1d52-6a52-4b6e-9a43-0d3a3b1d2c11'

export const FIXED_DEVICE: DeviceProperties = {
  app_version: '1.0.0',
  os_family: 'linux',
  os_version: '6.8.0',
  cpu_arch: 'x64',
  channel: 'dev',
  electron_version: '33.0.0',
}

export interface SentEvent {
  readonly event: TelemetryEvent
  readonly props: Record<string, unknown>
}

export function recordingTelemetry(): Telemetry & { readonly sent: SentEvent[] } {
  const sent: SentEvent[] = []
  const service = createTelemetry({
    sink: {
      capture: (_distinctId, event, properties) => {
        sent.push({ event: event as TelemetryEvent, props: properties })
      },
      shutdown: () => Promise.resolve(),
    },
    device: FIXED_DEVICE,
    identity: () => Promise.resolve(FIXED_INSTALL_ID),
  })
  service.setConsent(true)
  return Object.assign(service, { sent })
}
