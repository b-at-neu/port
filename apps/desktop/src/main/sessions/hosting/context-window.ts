import type { HostedQuery } from '@/main/platform/sdk'
import { isRecord } from '@/utils/guards'

// A stalled control request must never leave the context bar waiting on it.
export const CONTEXT_WINDOW_TIMEOUT_MS = 10_000

function timeoutRejection(ms: number): Promise<never> {
  return new Promise((_resolve, reject) => {
    AbortSignal.timeout(ms).addEventListener('abort', () => reject(new Error(`Timed out after ${ms}ms`)), { once: true })
  })
}

/** `null` on a failure, a timeout or an unusable answer, so the bar stays empty as it did before, never wrong. */
export async function readContextWindow(query: HostedQuery, sessionKey: string, timeoutMs: number = CONTEXT_WINDOW_TIMEOUT_MS): Promise<number | null> {
  try {
    const answer = await Promise.race([query.getContextUsage({ detail: 'summary' }), timeoutRejection(timeoutMs)])
    if (!isRecord(answer)) return null
    const window = answer['rawMaxTokens']
    return typeof window === 'number' && Number.isFinite(window) && window > 0 ? window : null
  } catch (error) {
    console.warn(`[hosting] could not read the context window for session ${sessionKey}`, error)
    return null
  }
}
