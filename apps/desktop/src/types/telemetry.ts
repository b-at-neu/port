import type { z } from 'zod'
import type { EventName as TelemetryEvent, EventProps } from '@/utils/telemetry/catalog'
import type { commonPropertiesSchema } from '@/utils/telemetry/properties'

export type { TelemetryEvent }

type CommonProperties = z.infer<typeof commonPropertiesSchema>
type CommonKey = keyof CommonProperties

/** What a caller passes: the event's own properties, never the common ones. */
export type TrackProps<E extends TelemetryEvent> = Omit<EventProps<E>, CommonKey>

export type DeviceProperties = Omit<CommonProperties, 'install_id'>

export interface TelemetrySink {
  capture(distinctId: string, event: string, properties: Record<string, unknown>): void
  shutdown(timeoutMs: number): Promise<void>
}

export interface Telemetry {
  readonly enabled: boolean
  /** `true` means accepted, not delivered; `false` means a parse failure, a send after shutdown, or an internal throw. Never throws. */
  track<E extends TelemetryEvent>(event: E, props: TrackProps<E>): boolean
  shutdown(): Promise<void>
}
