// Pure: whether a stacked pull request's base has moved out from under it. Fails toward no action on any missing fact.
import { refreshable } from '@/main/pipeline/moves'
import { actsOn } from '@/main/pipeline/tick/holds'
import type { ReconciledItem } from '@/types/state'

export type StackDecision =
  /** The base head isn't in the pull request's history; `upstream` is the old base tip a `--onto` rebase drops. */
  | { readonly kind: 'refresh'; readonly upstream: string | null }
  /** The base head is in the history and is newer than the one recorded. */
  | { readonly kind: 'record'; readonly oid: string }
  | { readonly kind: 'none' }

const NONE: StackDecision = { kind: 'none' }

export function stackRefreshOf(item: ReconciledItem): StackDecision {
  if (item.kind !== 'pull-request' || item.headRefOid === null || !actsOn(item)) return NONE
  const { ticket, stackBase } = item
  if (stackBase === null) return NONE
  if (ticket.stackDropOid !== null) return refreshable(ticket) ? { kind: 'refresh', upstream: ticket.stackDropOid } : NONE
  if (ticket.stackedOn === null && ticket.stackBaseOid === null) return NONE
  if (stackBase.status === 'AHEAD' || stackBase.status === 'IDENTICAL') {
    return ticket.stackedOn !== null && stackBase.oid !== ticket.stackBaseOid ? { kind: 'record', oid: stackBase.oid } : NONE
  }
  return refreshable(ticket) ? { kind: 'refresh', upstream: ticket.stackBaseOid } : NONE
}
