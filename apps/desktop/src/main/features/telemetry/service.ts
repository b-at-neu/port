// `ctx.telemetry`: validates, attaches the common properties and hands accepted events to the sink. Every failure fails closed, toward not sending.
import type { z } from 'zod'
import { CATALOG, type EventName } from '@/utils/telemetry/catalog'
import { commonPropertiesSchema } from '@/utils/telemetry/properties'
import type { DeviceProperties, Telemetry, TelemetrySink } from '@/types/telemetry'

export const TELEMETRY_SHUTDOWN_MS = 2_000
export const TELEMETRY_QUEUE_CAP = 100

const COMMON_MASK = Object.fromEntries(Object.keys(commonPropertiesSchema.shape).map((key) => [key, true as const])) as Record<keyof typeof commonPropertiesSchema.shape, true>

const ownSchemas = new Map<EventName, z.ZodType>()

function ownSchema(event: EventName): z.ZodType {
  let schema = ownSchemas.get(event)
  if (schema === undefined) {
    const full: z.ZodObject = CATALOG[event].properties
    schema = full.omit(COMMON_MASK)
    ownSchemas.set(event, schema)
  }
  return schema
}

interface Pending {
  readonly event: string
  readonly props: Record<string, unknown>
}

export function createTelemetry(params: { sink: TelemetrySink | null; device: DeviceProperties | null; identity: () => Promise<string | null> }): Telemetry {
  const { sink, device } = params
  const enabled = sink !== null && device !== null
  let queue: Pending[] = []
  let send: ((pending: Pending) => void) | null = null
  let off = false
  let resolving: Promise<void> | null = null
  let closed: Promise<void> | null = null

  function resolveIdentity(): Promise<void> {
    resolving ??= params.identity().then(
      (installId) => {
        const common = installId === null || device === null ? null : commonPropertiesSchema.safeParse({ ...device, install_id: installId })
        if (installId === null || common === null || !common.success) {
          off = true
          queue = []
          return
        }
        send = (pending) => {
          try {
            sink?.capture(installId, pending.event, { ...common.data, ...pending.props })
          } catch {
            // a failing sink must never reach the caller
          }
        }
        for (const pending of queue) send(pending)
        queue = []
      },
      () => {
        off = true
        queue = []
      },
    )
    return resolving
  }

  function track<E extends EventName>(event: E, props: unknown): boolean {
    try {
      if (closed !== null) return false
      const parsed = ownSchema(event).safeParse(props)
      if (!parsed.success) {
        console.error(`[telemetry] dropped an invalid '${event}' event`)
        return false
      }
      if (!enabled || off) return true
      const pending = { event, props: parsed.data as Record<string, unknown> }
      if (send !== null) send(pending)
      else if (queue.length < TELEMETRY_QUEUE_CAP) queue.push(pending)
      void resolveIdentity()
      return true
    } catch {
      return false
    }
  }

  function shutdown(): Promise<void> {
    closed ??= (async () => {
      if (resolving !== null) await resolving
      await sink?.shutdown(TELEMETRY_SHUTDOWN_MS)
    })().catch(() => undefined)
    return closed
  }

  return { enabled, track, shutdown }
}
