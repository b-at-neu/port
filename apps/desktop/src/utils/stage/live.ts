import type { HostedSessionSnapshot, SessionPhase } from '@/types/hosting'
import { isOpen, type Run } from '@/utils/pipeline/ticket'

/** A transcript belonging to a run Port already ended: recency is activity, a recorded-ended run is the liveness signal (ENGINEERING.md §4). No match (started outside Port) or an open run returns false. */
export function isEndedRunTranscript(sessionId: string, runs: readonly Run[]): boolean {
  const run = runs.find((r) => r.claudeSessionId === sessionId)
  return run !== undefined && !isOpen(run)
}

/** A session still running: neither closing nor ended. */
export function isRunningSession(phase: SessionPhase): boolean {
  return phase !== 'closing' && phase !== 'ended'
}

/** A running stage session whose run is still open; a session no run names yet (before run-start) counts as live. */
export function isLiveStageSession(session: Pick<HostedSessionSnapshot, 'phase' | 'sessionKey'>, runs: readonly Run[]): boolean {
  if (!isRunningSession(session.phase)) return false
  const run = runs.find((candidate) => candidate.sessionKey === session.sessionKey)
  return run === undefined || isOpen(run)
}

const HANDBACK_TEXT_CAP = 120

/** Truncates hand-back text for a one-line display. */
export function capHandbackText(text: string): string {
  return text.length > HANDBACK_TEXT_CAP ? `${text.slice(0, HANDBACK_TEXT_CAP)}…` : text
}

export interface OpenBlockedHandback {
  readonly kind: 'blocked'
  readonly reason: string
  readonly command: string | null
}

/** The blocked report an idle session is still waiting on; any turn started after it moves the phase off `ready`, which means it was answered. */
export function openHandbackOf(session: Pick<HostedSessionSnapshot, 'phase' | 'lastResult' | 'recordedHandback'>): OpenBlockedHandback | null {
  if (session.phase !== 'ready' || session.lastResult === null || session.lastResult.isError) return null
  const recorded = session.recordedHandback
  if (recorded?.kind !== 'blocked') return null
  return { kind: 'blocked', reason: recorded.reason, command: recorded.command }
}

/** The agent is busy right now, a narrower question than whether the session is still running. */
export function isTurnActive(phase: SessionPhase): boolean {
  return phase === 'starting' || phase === 'streaming'
}
