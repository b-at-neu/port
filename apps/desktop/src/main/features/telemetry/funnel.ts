// Reports each setup preflight once per launch, and again only when its result changes: the settings screens re-query on focus.
import type { Telemetry } from '@/types/telemetry'
import type { PreflightOutcome } from '@/utils/telemetry/funnel'

export interface Funnel {
  readonly preflight: (outcome: PreflightOutcome) => void
}

export function createFunnel(telemetry: Pick<Telemetry, 'track'>): Funnel {
  const last = new Map<PreflightOutcome['check'], string>()
  return {
    preflight: (outcome) => {
      const key = `${String(outcome.passed)}:${outcome.reason}`
      if (last.get(outcome.check) === key) return
      last.set(outcome.check, key)
      telemetry.track('preflight_finished', outcome)
    },
  }
}
