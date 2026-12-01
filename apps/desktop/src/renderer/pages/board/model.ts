// Pure: why a Board item is held and what it waits for, as structured reasons the footer renders,
// and which controls the item pane's actions row shows — no copy here.
import { OPERATOR_DECISIONS } from '@/types/actions'
import type { OperatorDecision, OverrideStage } from '@/types/actions'
import type { BlockedOn, BoardItemRow } from '@/types/board'
import type { DispatchOwner } from '@/types/dispatch'
import type { TickHeld } from '@/types/tick'
import { needsYouKindOf } from '@/utils/pipeline/stages'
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

export type PaneDecision = { readonly kind: 'review-plan' } | { readonly kind: 'decision'; readonly decision: OperatorDecision }

export interface PaneControls {
  readonly toggle: 'hold' | 'resume' | null
  readonly overrideTargets: readonly OverrideStage[]
  readonly refresh: boolean
  readonly decision: PaneDecision | null
}

function paneDecisionOf(row: BoardItemRow): PaneDecision | null {
  if (row.item.kind === 'issue' && needsYouKindOf(row.view, false) === 'plan-review' && !row.autoApproving) return { kind: 'review-plan' }
  const decision = OPERATOR_DECISIONS.find((candidate) => row.decisions[candidate].available)
  return decision === undefined ? null : { kind: 'decision', decision }
}

/** Which of the pane's four slots render: Hold or Resume, Override stage, Refresh, and at most one decision. */
export function paneControlsOf(row: BoardItemRow): PaneControls {
  const toggle = row.actions.resume.available ? 'resume' : row.actions.hold.available ? 'hold' : null
  return {
    toggle,
    overrideTargets: row.override.available ? row.override.targets : [],
    refresh: row.actions.refresh.available,
    decision: paneDecisionOf(row),
  }
}
