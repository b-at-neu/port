import type { HostedQuery } from '@/main/platform/sdk'
import type { PlanUsage } from '@/types/hosting'
import { isRecord } from '@/utils/guards'

// The only reader of the SDK's experimental usage request; an SDK change is a fix in this file alone.
export const PLAN_USAGE_TIMEOUT_MS = 10_000

function timeoutRejection(ms: number): Promise<never> {
  return new Promise((_resolve, reject) => {
    AbortSignal.timeout(ms).addEventListener('abort', () => reject(new Error(`Timed out after ${ms}ms`)), { once: true })
  })
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function narrow(answer: unknown): PlanUsage | null {
  if (!isRecord(answer) || answer['rate_limits_available'] !== true) return null
  const limits = answer['rate_limits']
  if (!isRecord(limits)) return null
  const fiveHour = limits['five_hour']
  const meter = limits['meter']
  if (!isRecord(fiveHour) || !isRecord(meter)) return null

  const percent = finiteNumber(fiveHour['utilization'])
  if (percent === null || percent < 0) return null
  const resetsAtRaw = fiveHour['resets_at']
  if (typeof resetsAtRaw !== 'string') return null
  const resets = new Date(resetsAtRaw)
  if (Number.isNaN(resets.getTime())) return null

  const showFrom = finiteNumber(meter['show_from'])
  const warning = finiteNumber(meter['warning'])
  const critical = finiteNumber(meter['critical'])
  if (showFrom === null || warning === null || critical === null) return null
  if (!(showFrom >= 0 && showFrom <= warning && warning <= critical && critical <= 100)) return null

  return { fiveHour: { percent, resetsAt: resets.toISOString() }, meter: { showFrom, warning, critical } }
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
