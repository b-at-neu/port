import type { z } from 'zod'
import type { EventName as TelemetryEvent, EventProps } from '@/utils/telemetry/catalog'
import type { commonPropertiesSchema } from '@/utils/telemetry/properties'

export type { TelemetryEvent }

type CommonProperties = z.infer<typeof commonPropertiesSchema>
type CommonKey = keyof CommonProperties

/** What a caller passes: the event's own properties, never the common ones. */
export type TrackProps<E extends TelemetryEvent> = Omit<EventProps<E>, CommonKey>

export type ToolVersions = Pick<TrackProps<'app_launched'>, 'claude_version' | 'gh_version' | 'git_version' | 'plugin_version'>

export type ScrubbedError = Pick<TrackProps<'app_error'>, 'error_class' | 'fingerprint' | 'top_frame'>
export type ErrorSource = TrackProps<'app_error'>['source']
export type ErrorArea = TrackProps<'app_error'>['area']

export interface ErrorReporter {
  /** Never throws. */
  report(area: ErrorArea, source: ErrorSource, error: ScrubbedError): void
}

export type DeviceProperties = Omit<CommonProperties, 'install_id'>

export interface TelemetrySink {
  capture(distinctId: string, event: string, properties: Record<string, unknown>): void
  shutdown(timeoutMs: number): Promise<void>
}

export interface Telemetry {
  readonly enabled: boolean
  /** `true` means accepted, not delivered; `false` means a parse failure, a send after shutdown, or an internal throw. Never throws. */
  track<E extends TelemetryEvent>(event: E, props: TrackProps<E>): boolean
  /** Consent starts pending: events queue and nothing is sent until the first call. `false` drops the queue and every later event. */
  setConsent(on: boolean): void
  shutdown(): Promise<void>
}

/** The `telemetry.state` reply. */
export interface TelemetryState {
  /** The build can send at all (it has a key). */
  readonly sends: boolean
  /** The effective consent. */
  readonly enabled: boolean
  /** `false` when the saved choice could not be read. */
  readonly readable: boolean
  readonly noticeDue: boolean
  readonly installId: string | null
  readonly privacyUrl: string
  readonly termsUrl: string
}

export type ConsentSetResult = { readonly ok: true } | { readonly ok: false; readonly message: string }
