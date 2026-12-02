import type { HostedSessionSnapshot, SessionPhase } from '@/types/hosting'
import { classifyHandbackText, type HandbackText } from '@/utils/stage/handback-text'

/** A session still running: neither closing nor ended. */
export function isRunningSession(phase: SessionPhase): boolean {
  return phase !== 'closing' && phase !== 'ended'
}

/** The hand-back an idle session is still waiting on; any turn started after it moves the phase off `ready`, which means it was answered. */
export function openHandbackOf(session: Pick<HostedSessionSnapshot, 'phase' | 'lastResult'>): HandbackText {
  if (session.phase !== 'ready' || session.lastResult === null || session.lastResult.isError) return null
  return classifyHandbackText(session.lastResult.text ?? '')
}

/** The agent is busy right now, a narrower question than whether the session is still running. */
export function isTurnActive(phase: SessionPhase): boolean {
  return phase === 'starting' || phase === 'streaming'
}
