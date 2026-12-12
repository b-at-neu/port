// What the Usage data card and the first-run notice decide from `telemetry.state`; pure.
import type { TELEMETRY_GROUPS } from '@/utils/telemetry/catalog'
import type { TelemetryState } from '@/types/telemetry'

type Group = (typeof TELEMETRY_GROUPS)[number]

export type CardView = 'never' | 'unreadable' | 'on' | 'off'

/** The distinct groups the catalog's events use, in first-seen order. */
export function collectedGroups(catalog: Readonly<Record<string, { readonly group: Group }>>): readonly Group[] {
  const seen: Group[] = []
  for (const entry of Object.values(catalog)) {
    if (!seen.includes(entry.group)) seen.push(entry.group)
  }
  return seen
}

export function cardView(state: Pick<TelemetryState, 'sends' | 'readable' | 'enabled'>): CardView {
  if (!state.sends) return 'never'
  if (!state.readable) return 'unreadable'
  return state.enabled ? 'on' : 'off'
}

/** The notice opens only on a successful read that says it is due; a loading or failed read never opens it. */
export function noticeOpen(query: { readonly status: 'pending' | 'error' | 'success'; readonly data: Pick<TelemetryState, 'noticeDue'> | undefined }): boolean {
  return query.status === 'success' && query.data?.noticeDue === true
}
