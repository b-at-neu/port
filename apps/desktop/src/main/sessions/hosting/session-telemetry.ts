import type { HostedSessionSnapshot, SessionEnd } from '@/types/hosting'
import type { TrackProps } from '@/types/telemetry'

type SessionKind = TrackProps<'session_started'>['kind']
type SessionOutcome = TrackProps<'session_ended'>['outcome']

export function sessionKindOf(snapshot: Pick<HostedSessionSnapshot, 'stage' | 'flow'>): SessionKind {
  if (snapshot.stage !== null) return 'stage'
  return snapshot.flow !== null ? 'flow' : 'interactive'
}

export function sessionOutcomeOf(end: Pick<SessionEnd, 'reason'> | null): SessionOutcome {
  if (end === null) return 'failed'
  if (end.reason === 'completed') return 'completed'
  return end.reason === 'closed' ? 'interrupted' : 'failed'
}
