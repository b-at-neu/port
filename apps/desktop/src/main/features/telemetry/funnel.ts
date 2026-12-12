// Reports each setup preflight once per launch, and again only when its result changes: the settings screens re-query on focus.
import type { Telemetry, ToolVersions } from '@/types/telemetry'
import type { PreflightOutcome } from '@/utils/telemetry/funnel'

export interface Funnel {
  readonly preflight: (outcome: PreflightOutcome) => void
}

/** `versions` never rejects; a preflight waits for it so every event carries the same tool versions. */
export function createFunnel(telemetry: Pick<Telemetry, 'track'>, versions: Promise<ToolVersions>): Funnel {
  const last = new Map<PreflightOutcome['check'], string>()
  return {
    preflight: (outcome) => {
      const key = `${String(outcome.passed)}:${outcome.reason}`
      if (last.get(outcome.check) === key) return
      last.set(outcome.check, key)
      void versions.then((tools) => telemetry.track('preflight_finished', { ...outcome, ...tools }))
    },
  }
}
