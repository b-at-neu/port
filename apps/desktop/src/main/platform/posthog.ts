// The only module that imports `posthog-node`; a delivery failure never reaches a caller.
import { PostHog } from 'posthog-node'
import type { TelemetrySink } from '@/types/telemetry'

export const POSTHOG_HOST = 'https://us.i.posthog.com'

export function createPosthogSink(key: string | null): TelemetrySink | null {
  if (key === null || key === '') return null
  const client = new PostHog(key, { host: POSTHOG_HOST, disableGeoip: true, flushAt: 1 })
  client.on('error', (error: unknown) => {
    console.error('[telemetry] delivery failed', error instanceof Error ? error.name : 'unknown')
  })
  return {
    capture(distinctId, event, properties) {
      try {
        client.capture({ distinctId, event, properties: { ...properties, $process_person_profile: false } })
      } catch (error) {
        console.error('[telemetry] capture failed', error instanceof Error ? error.name : 'unknown')
      }
    },
    async shutdown(timeoutMs) {
      try {
        await client.shutdown(timeoutMs)
      } catch (error) {
        console.error('[telemetry] shutdown failed', error instanceof Error ? error.name : 'unknown')
      }
    },
  }
}
