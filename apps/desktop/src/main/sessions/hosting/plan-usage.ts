import type { HostedQuery } from '@/main/platform/sdk'
import type { PlanUsage } from '@/types/hosting'
import { isRecord } from '@/utils/guards'

// The only reader of the SDK's experimental usage request; an SDK change is a fix in this file alone.
export const PLAN_USAGE_TIMEOUT_MS = 10_000

export const DEFAULT_METER_THRESHOLDS = { warning: 75, critical: 90 } as const

function timeoutRejection(ms: number): Promise<never> {
  return new Promise((_resolve, reject) => {
    AbortSignal.timeout(ms).addEventListener('abort', () => reject(new Error(`Timed out after ${ms}ms`)), { once: true })
  })
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function meterThresholds(value: unknown): PlanUsage['meter'] {
  if (!isRecord(value)) return DEFAULT_METER_THRESHOLDS
  const warning = finiteNumber(value['warning'])
  const critical = finiteNumber(value['critical'])
  if (warning === null || critical === null) return DEFAULT_METER_THRESHOLDS
  if (!(warning >= 0 && warning <= critical && critical <= 100)) return DEFAULT_METER_THRESHOLDS
  return { warning, critical }
}

function narrow(answer: unknown): PlanUsage | null {
  if (!isRecord(answer) || answer['rate_limits_available'] !== true) return null
  const limits = answer['rate_limits']
  if (!isRecord(limits)) return null

  const meter = meterThresholds(limits['meter'])
  const fiveHour = limits['five_hour']
  if (!isRecord(fiveHour)) return { fiveHour: { percent: 0, resetsAt: null }, meter }

  const rawPercent = finiteNumber(fiveHour['utilization'])
  const percent = rawPercent !== null && rawPercent >= 0 ? rawPercent : 0

  const resetsAtRaw = fiveHour['resets_at']
  let resetsAt: string | null = null
  if (typeof resetsAtRaw === 'string') {
    const resets = new Date(resetsAtRaw)
    if (!Number.isNaN(resets.getTime())) resetsAt = resets.toISOString()
  }

  return { fiveHour: { percent, resetsAt }, meter }
}

/** `null` on any failure, timeout or unusable answer, so the bar hides rather than showing a wrong number. */
export async function readPlanUsage(query: HostedQuery, sessionKey: string, timeoutMs: number = PLAN_USAGE_TIMEOUT_MS): Promise<PlanUsage | null> {
  if (typeof query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET !== 'function') return null
  try {
    const answer = await Promise.race([query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }), timeoutRejection(timeoutMs)])
    return narrow(answer)
  } catch (error) {
    console.warn(`[hosting] could not read plan usage for session ${sessionKey}`, error)
    return null
  }
}
