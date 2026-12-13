// Per-pass repair of runs that ended with a hand-back their ticket never settled.
import type { ReadyEntry } from '@/types/actions'
import type { RunStore } from '@/types/stage'
import type { Platform } from '@/main/platform'
import type { StateWriteContext } from '@/main/pipeline/context'
import { escalateToHuman } from '@/main/pipeline/operator/escalate'
import { strandedRunIntent } from '@/main/pipeline/incidents/raise'
import { repairOf, type StrandedReason } from '@/main/pipeline/stranded'
import type { StageHandoff } from '@/main/dispatch/handoff'

type ReconcileContext = StateWriteContext & Pick<Platform, 'clock' | 'paths'>

const REASON_COPY: Readonly<Record<StrandedReason, (detail: string | null) => string>> = {
  'no-plan-file': () => 'no plan was recorded with the run',
  refused: (detail) => `the write was refused (\`${detail ?? 'unknown'}\`)`,
  'settled-but-running': () => 'the write landed but the ticket is still running',
}

export function escalationBody(runId: string, token: string, reason: StrandedReason, detail: string | null): string {
  return `## Pipeline Escalation\nRun \`${runId}\` ended with \`${token}\`, but its hand-back could not be applied: ${REASON_COPY[reason](detail)}.\nRe-run the stage, or move the ticket by hand.`
}

/** Settles each stranded run from what it recorded, or moves its ticket to Needs you. Without a viewer nothing is escalated: it fails toward leaving the ticket as it is and retrying next pass, never toward a write with no assignee. */
export async function reconcileStranded(ctx: ReconcileContext, runs: Pick<RunStore, 'unsettled'>, entry: ReadyEntry, handoff: StageHandoff, viewer: string | null): Promise<void> {
  const pending = handoff.pendingNumbers(entry.id)
  for (const stranded of runs.unsettled(entry.id)) {
    const { record, outcome } = stranded
    const repair = repairOf(stranded, { pending: pending.has(record.number), result: handoff.resultFor(record.sessionKey), now: ctx.clock.now() })
    if (repair.kind === 'wait') continue
    if (repair.kind === 'settle') {
      handoff.settle(entry.id, record, outcome, repair.plan)
      continue
    }
    if (viewer === null) continue
    const token = outcome.handback?.token ?? 'no hand-back'
    await escalateToHuman(ctx, {
      entry,
      kind: record.kind,
      number: record.number,
      viewer,
      body: escalationBody(record.runId, token, repair.reason, repair.detail),
      action: 'observe-stranded-run',
      incident: strandedRunIntent({ runId: record.runId, sessionKey: record.sessionKey, endedAt: stranded.endedAt }, outcome.handback?.token ?? null, repair.reason, repair.detail),
      auditDir: ctx.paths.userData,
      scratchDir: ctx.paths.temp,
    })
  }
}
