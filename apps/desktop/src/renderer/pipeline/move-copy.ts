// The strings for ending a live session and moving a ticket by hand: Hold's confirm and the Override menu's confirm and result.
import type { ItemOverrideResult, OverrideStage } from '@/types/actions'
import type { BoardItemRow, LiveStage } from '@/types/board'
import type { ActionToast } from '@/types/toast'
import { STAGE_AGENT_NAMES, actionResultCopy, moveResultOf } from '@/renderer/pipeline/copy'

/** Structurally a `ConfirmSpec`; declared here because this folder is type-checked without JSX. */
interface MoveConfirm {
  readonly title: string
  readonly description: string
  readonly confirmLabel: string
  readonly tone: 'default' | 'destructive'
}

export const OVERRIDE_TARGET_LABELS: Readonly<Record<OverrideStage, string>> = {
  plan: 'Plan',
  implement: 'Implement',
  review: 'Review',
  revise: 'Revise',
  merge: 'Ready to merge',
}

export function holdConfirm(row: BoardItemRow & { readonly liveStage: LiveStage }): MoveConfirm {
  const n = String(row.ticket.ref.number)
  return {
    title: `Hold #${n}?`,
    description: `Ends #${n}'s live ${STAGE_AGENT_NAMES[row.liveStage.agent]} session. Resume queues it again.`,
    confirmLabel: 'End session and hold',
    tone: 'destructive',
  }
}

export function overrideConfirm(number: number, to: OverrideStage, liveStage: LiveStage | null, approvedHead: boolean): MoveConfirm {
  const n = String(number)
  const target = OVERRIDE_TARGET_LABELS[to]
  const live = liveStage === null ? null : STAGE_AGENT_NAMES[liveStage.agent]
  const skipsReview = to === 'review' && approvedHead
  const description = skipsReview
    ? live === null
      ? `#${n}'s head is already approved, so it skips the review and goes to Ready to merge. No agent runs.`
      : `Ends #${n}'s live ${live} session. Its head is already approved, so it then goes to Ready to merge. No agent runs.`
    : to === 'merge'
      ? live === null
        ? `Sets #${n} to ${target}. No agent runs.`
        : `Ends #${n}'s live ${live} session and sets it to ${target}. No agent runs.`
      : live === null
        ? `Starts the ${to} agent on #${n}.`
        : `Ends #${n}'s live ${live} session, then starts the ${to} agent.`
  return { title: `Move #${n} to ${target}?`, description, confirmLabel: `Move to ${target}`, tone: live === null ? 'default' : 'destructive' }
}

export function overridePending(number: number): string {
  return `Moving #${String(number)}…`
}

function toast(tone: ActionToast['tone'], title: string): ActionToast {
  return { tone, title, description: null, action: null, cancel: null }
}

/** Success whenever the state moved; a stale label reads as info with the row action's result line, and a refusal as an error. */
export function overrideResultToast(number: number, to: OverrideStage, result: ItemOverrideResult, now: Date, approvedHead: boolean): ActionToast {
  const n = String(number)
  const moved = moveResultOf(result)
  if (moved === 'moved' && result.ok) {
    const target = OVERRIDE_TARGET_LABELS[to]
    if (to === 'merge') return toast('success', `Moved #${n} to ${target}.`)
    if (to === 'review' && approvedHead) return toast('success', `Moved #${n} to ${target}. Its head is already approved, so it goes to Ready to merge on the next pass.`)
    if (result.startsNow) return toast('success', `Moved #${n} to ${target}. The ${to} agent starts now.`)
    return toast('success', `Moved #${n} to ${target}. It waits in the queue until the repository runs it.`)
  }
  return toast(moved === 'label-stale' ? 'info' : 'error', actionResultCopy({ action: 'hold', number, currentStageName: null, result, now }))
}
