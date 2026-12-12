import type { ActionKind } from '@/main/app/define'
import type { MutationName } from '@/main/app/router'
import type { TrackProps } from '@/types/telemetry'

/** Every mutation not listed here is counted as a feature use, so a new mutation is covered with no extra code. */
export const UNTRACKED_MUTATIONS = [
  'transcript.tailOpen', // the transcript poll loop
  'transcript.tailPoll', // the transcript poll loop
  'transcript.tailClose', // the transcript poll loop
  'session.attach', // runs when a session view opens; screen_viewed already counts the screen
  'notify.needsYou', // fired by the needs-you watcher, not by the operator
  'board.refresh', // also a follow-up after gate answers, decisions and claims
  'telemetry.screenViewed', // telemetry's own channel
] as const satisfies readonly MutationName[]

/** False only for the typed `{ ok: false }` reply. */
export function succeeded(result: unknown): boolean {
  return !(typeof result === 'object' && result !== null && 'ok' in result && result.ok === false)
}

export function featureUsage(action: { readonly name: string; readonly kind: ActionKind }, ok: boolean): TrackProps<'feature_used'> | null {
  if (action.kind === 'query') return null
  if ((UNTRACKED_MUTATIONS as readonly string[]).includes(action.name)) return null
  return { action: action.name, kind: action.kind, ok }
}
