// One key per event, so a dismissal hides that event for good while a new event on the same ticket
// still shows. The switch is exhaustive: a new kind is a compile error, never an undismissable row.
import type { BoardItemRow, NeedsYouItem } from '@/types/board'
import { stageGroupOf } from '@/utils/pipeline/stages'

/** When the ticket last moved, or last moved into its current stage when `inCurrentStage`. */
function newestMoveAt(row: BoardItemRow | null, inCurrentStage = false): string {
  const ticket = row?.item.ticket
  const moves = (ticket?.history ?? []).filter((event) => event.to !== null && (!inCurrentStage || event.to.stage === ticket?.stage))
  return moves[moves.length - 1]?.at ?? ''
}

function eventOf(item: NeedsYouItem): string {
  switch (item.kind) {
    case 'stuck-ticket':
      return newestMoveAt(item.matchedRow, true)
    case 'stuck-repo':
      return `${item.cause}|${item.since ?? ''}`
    case 'plan-review':
    case 'ready-to-merge':
    case 'needs-human':
    case 'blocked':
      return newestMoveAt(item.row, true)
    case 'stage-interrupted':
    case 'worktree-leftover':
      return `${item.interrupted.id}@${item.interrupted.interruptedAt}`
    case 'usage-limit':
      return `${item.resetsAt ?? ''}|${item.entries.map((entry) => entry.id).sort().join(',')}`
    case 'stage-question':
    case 'flow-waiting':
    case 'stage-approval':
    case 'session-permission':
      return item.permissionId
    case 'held':
      return `${item.held.reason}|${item.matchedRow?.item.headRefOid ?? ''}`
    case 'stalled':
      return `${item.claim.class}|${newestMoveAt(item.matchedRow)}`
    case 'budget':
      return `${item.note.kind}|${newestMoveAt(item.matchedRow)}`
    case 'half-labelled':
      return item.repair.shape === 'mirror-failed' ? `mirror-failed|${item.repair.mirror?.at ?? ''}` : `${item.repair.shape}|${stageGroupOf(item.repair.view).key}`
    case 'dispatch-failed':
      return `${item.record.agent}|${item.record.detail ?? ''}`
    case 'stack-unlinked':
      return `${item.failure.cause}|${String(item.failure.base)}|${item.failure.at}`
  }
}

/** `dismissKeyOf(item)` — `kind:repoId:number:<event>`; the event part is each kind's own identity of "this occurrence". */
export function dismissKeyOf(item: NeedsYouItem): string {
  return `${item.kind}:${item.repoId ?? ''}:${item.number === null ? '' : String(item.number)}:${eventOf(item)}`
}
