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

/** A pull request GitHub already chains onto its open base pull request, and that pair is not yet linked into a stack. */
export function stackLinkOf(item: ReconciledItem, items: readonly ReconciledItem[], linked: number | undefined): { readonly base: number; readonly bottomBase: string } | null {
  if (item.kind !== 'pull-request' || !actsOn(item) || item.ticket.stackedOn === null || item.baseRefName === null) return null
  const stackedOn = item.ticket.stackedOn
  const base = items.find((i) => i.kind === 'pull-request' && i.ticket?.ticket === stackedOn && i.state === 'OPEN')
  if (base?.headRefName == null || base.baseRefName === null) return null
  if (item.baseRefName !== base.headRefName || linked === base.number) return null
  return { base: base.number, bottomBase: base.baseRefName }
}

// The queued revision reads the operator's rebase decisions; a refresh dispatched first would not.
function clearedEscalation(ticket: { readonly history: readonly { readonly action: string }[] }): boolean {
  return ticket.history.at(-1)?.action === 'unblock'
}

export function stackRefreshOf(item: ReconciledItem): StackDecision {
  if (item.kind !== 'pull-request' || item.headRefOid === null || !actsOn(item)) return NONE
  const { ticket, stackBase } = item
  if (stackBase === null) return NONE
  if (ticket.stackDropOid !== null) return refreshable(ticket) && !clearedEscalation(ticket) ? { kind: 'refresh', upstream: ticket.stackDropOid } : NONE
  if (ticket.stackedOn === null && ticket.stackBaseOid === null) return NONE
  if (stackBase.status === 'AHEAD' || stackBase.status === 'IDENTICAL') {
    return ticket.stackedOn !== null && stackBase.oid !== ticket.stackBaseOid ? { kind: 'record', oid: stackBase.oid } : NONE
  }
  return refreshable(ticket) && !clearedEscalation(ticket) ? { kind: 'refresh', upstream: ticket.stackBaseOid } : NONE
}
