// Pure: why a Board item is held and what it waits for, as structured reasons the footer renders — no copy here.
import type { BlockedOn, BoardItemRow } from '@/types/board'
import type { DispatchOwner } from '@/types/dispatch'
import type { TickHeld } from '@/types/tick'
import type { Gate, Hold } from '@/utils/pipeline/ticket'

export type HoldReason =
  | { readonly kind: 'blocked'; readonly blockedOn: BlockedOn }
  | { readonly kind: 'waiting'; readonly gate: Gate }
  | { readonly kind: 'held'; readonly on: Hold }
  | { readonly kind: 'tick'; readonly held: TickHeld; readonly owner: DispatchOwner }

/** The holds the tick report never speaks to, so the record's own line is the only statement of them. */
const RECORD_ONLY_HOLDS: readonly Hold[] = ['paused', 'budget', 'capacity']

/** In order: blocked, waiting on you, the record's hold, then each tick hold. */
export function holdReasonsOf(row: BoardItemRow): readonly HoldReason[] {
  const reasons: HoldReason[] = []
  if (row.blockedOn !== null) reasons.push({ kind: 'blocked', blockedOn: row.blockedOn })
  if (row.view.status.kind === 'waiting-on-you' && !row.autoApproving) reasons.push({ kind: 'waiting', gate: row.view.status.gate })
  const status = row.item.ticket?.status
  if (status?.kind === 'held' && (RECORD_ONLY_HOLDS.includes(status.on) || row.held === null)) reasons.push({ kind: 'held', on: status.on })
  if (row.held !== null) {
    const { owner } = row.held
    for (const held of row.held.entries) reasons.push({ kind: 'tick', held, owner })
  }
  return reasons
}
