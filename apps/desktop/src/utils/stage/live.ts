import type { SessionPhase } from '@/types/hosting'

/** A session still running: neither closing nor ended. */
export function isRunningSession(phase: SessionPhase): boolean {
  return phase !== 'closing' && phase !== 'ended'
}

/** The agent is busy right now, a narrower question than whether the session is still running. */
export function isTurnActive(phase: SessionPhase): boolean {
  return phase === 'starting' || phase === 'streaming'
}
