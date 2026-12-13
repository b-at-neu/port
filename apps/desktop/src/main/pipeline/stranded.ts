// Pure: what to do with a run that ended with a hand-back while its ticket still runs it.
import { SOURCE_BASE_INTERVAL_MS } from '@/types/board'
import type { StageLabelResult } from '@/types/stage-labels'
import type { UnsettledStage } from '@/types/stage'
import type { StagePlanFile } from '@/utils/pipeline/ticket'

export type StrandedReason = 'no-plan-file' | 'refused' | 'settled-but-running'

export type Repair =
  | { readonly kind: 'wait' }
  | { readonly kind: 'settle'; readonly plan: StagePlanFile | null }
  | { readonly kind: 'escalate'; readonly reason: StrandedReason; readonly detail: string | null }

export interface RepairFacts {
  /** Whether a hand-back write for the ticket is still being attempted. */
  readonly pending: boolean
  /** What this process's own settle of the run came to, `null` when it never settled or is pending. */
  readonly result: StageLabelResult | null
  readonly now: Date
}

/** Waits while a settle may still be in flight, never re-settles what this process already saw refused or applied, and escalates what no write can fix. */
export function repairOf(stranded: Pick<UnsettledStage, 'outcome' | 'plan' | 'endedAt'>, { pending, result, now }: RepairFacts): Repair {
  if (pending) return { kind: 'wait' }
  if (now.getTime() < Date.parse(stranded.endedAt) + SOURCE_BASE_INTERVAL_MS.github) return { kind: 'wait' }
  if (result?.kind === 'refused') return { kind: 'escalate', reason: 'refused', detail: result.reason }
  if (result?.kind === 'applied') return { kind: 'escalate', reason: 'settled-but-running', detail: null }
  if (stranded.outcome.handback?.token === 'plan-written' && stranded.plan === null) return { kind: 'escalate', reason: 'no-plan-file', detail: null }
  return { kind: 'settle', plan: stranded.plan }
}
