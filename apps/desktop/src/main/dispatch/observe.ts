// The observation pass: one write per observation, its outcome mapped onto the record the Board shows. A throw
// from the write becomes `outcome: 'failed'`, never a pass that stops partway through.
import type { ReadyEntry } from '@/types/actions'
import type { ObservationRecord, WriteObservation } from '@/types/dispatch'
import type { RepositoryState } from '@/types/state'
import type { TickObservation } from '@/types/tick'
import type { WriteOutcome } from '@/types/writes'
import type { Platform } from '@/main/platform'
import type { StateWriteContext } from '@/main/pipeline/context'
import { applyObservation } from '@/main/pipeline/operator/observe'
import { rerunChecks } from '@/main/pipeline/operator/rerun'
import { applyStageTransition } from '@/main/pipeline/operator/stage'
import { draftOf, noRelated, stackLinkIntent } from '@/main/pipeline/incidents/raise'
import { linkStack } from '@/main/github/writes/stack-link'
import { requestRead, type DispatchContext } from '@/main/dispatch/context'

const OBSERVED_LIMIT = 20

type ObservationContext = StateWriteContext & Pick<Platform, 'clock' | 'paths'> & { readonly telemetry: DispatchContext['telemetry']; readonly live: Pick<DispatchContext['live'], 'watcher' | 'memos'> }

/** The mutable slice of `RepoDispatcherState` this pass reads and writes. */
interface ObservationPassState {
  observed: ObservationRecord[]
  observedWriteAt: Map<number, string>
}

/** `WriteOutcome` → `ObservationRecord.outcome` mapping. */
function observationOutcomeOf(outcome: WriteOutcome): ObservationRecord['outcome'] {
  switch (outcome.kind) {
    case 'applied':
    case 'mirror-failed':
      return 'written'
    case 'no-op':
      return 'already'
    case 'precondition-failed':
    case 'item-unavailable':
      return 'moved'
    case 'ownership-unreadable':
    case 'owned-by-terminal':
    case 'unresolvable-label':
      return 'refused'
    case 'verify-failed':
    case 'write-failed':
    case 'state-unsaved':
      return 'failed'
  }
}

function pushObserved(state: ObservationPassState, record: ObservationRecord): void {
  const next = [...state.observed, record]
  state.observed = next.length > OBSERVED_LIMIT ? next.slice(next.length - OBSERVED_LIMIT) : next
}

/** The link is remembered per base whether or not it applied, so a failure is not retried every poll; the operator's Retry link or a restart retries it. A failure raises an incident and stays on the memo for Needs you. */
async function applyStackLink(ctx: ObservationContext, entry: ReadyEntry, observation: Extract<TickObservation, { readonly kind: 'stack-link' }>): Promise<ObservationRecord['outcome']> {
  const result = await linkStack(ctx, { repo: entry.config.repo, repoId: entry.id, auditDir: ctx.paths.userData }, { number: observation.number, base: observation.base, bottomBase: observation.bottomBase, cwd: entry.path })
  const failure = result.kind === 'applied' ? null : { number: observation.number, base: observation.base, cause: result.kind, message: result.message, at: ctx.clock.now().toISOString() }
  ctx.live.memos.stackLinkMemo.set(entry.id, observation.number, observation.base, failure)
  if (result.kind === 'applied') return 'written'
  const draft = draftOf(stackLinkIntent(result.kind), { repo: entry.config.repo, kind: observation.itemKind, number: observation.number }, { kind: result.kind }, noRelated())
  void ctx.stores.incidentLog.record(draft).catch(() => undefined)
  return 'failed'
}

/** An adoption goes through the hand-back table and its verification, never a label plan of its own; a re-run is remembered per head whether or not it started, so one head is never re-run twice. */
async function applyOwnWrite(ctx: ObservationContext, entry: ReadyEntry, observation: Extract<TickObservation, { readonly kind: 'adopt' | 'rerun-checks' | 'stack-base' | 'stack-link' }>): Promise<ObservationRecord['outcome']> {
  if (observation.kind === 'stack-link') return applyStackLink(ctx, entry, observation)
  if (observation.kind === 'stack-base') {
    const result = await ctx.stores.pipelineState.apply(entry.id, { kind: 'pull-request', number: observation.number }, { kind: 'stack-base', oid: observation.oid }, null)
    return result.ok ? 'written' : 'failed'
  }
  if (observation.kind === 'rerun-checks') {
    const result = await rerunChecks(ctx, { entry, number: observation.number, runs: observation.runs, auditDir: ctx.paths.userData })
    ctx.live.memos.rerunMemo.set(entry.id, observation.number, observation.headRefOid)
    return result === 'applied' ? 'written' : 'failed'
  }
  const record = { number: observation.number, kind: observation.itemKind, agent: observation.agent, stage: observation.stage }
  const result = await applyStageTransition(ctx, { entry, record, event: { kind: 'adopt', handback: observation.handback }, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp })
  if (result.kind === 'applied') return 'written'
  if (result.reason === 'moved') return 'moved'
  return result.retryable ? 'failed' : 'refused'
}

export async function runObservationPass(
  ctx: ObservationContext,
  entry: ReadyEntry,
  observable: readonly TickObservation[],
  repository: Extract<RepositoryState, { readonly ok: true }>,
  state: ObservationPassState,
  liveNumbers: ReadonlySet<number>,
): Promise<void> {
  const fetchedAt = 'at' in repository.freshness.github ? repository.freshness.github.at : null
  const itemsByNumber = new Map(repository.items.map((item) => [item.number, item] as const))

  let commentPosted = false
  for (const observation of observable) {
    const lastWriteAt = state.observedWriteAt.get(observation.number)
    if (fetchedAt !== null && lastWriteAt !== undefined && lastWriteAt >= fetchedAt) continue

    const item = itemsByNumber.get(observation.number)
    if (item === undefined) continue
    if (observation.kind === 'adopt' && liveNumbers.has(observation.number)) continue

    const at = ctx.clock.now().toISOString()
    try {
      if (observation.kind === 'adopt' || observation.kind === 'rerun-checks' || observation.kind === 'stack-base' || observation.kind === 'stack-link') {
        const outcome = await applyOwnWrite(ctx, entry, observation)
        state.observedWriteAt.set(observation.number, at)
        pushObserved(state, { kind: observation.kind, number: observation.number, itemKind: observation.itemKind, at, outcome, comment: 'none' })
        continue
      }
      const result = await applyObservation(ctx, { entry, item, observation: observation as WriteObservation, snapshotAt: fetchedAt, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp })
      state.observedWriteAt.set(observation.number, at)
      if (observationOutcomeOf(result.labels) === 'written') {
        if (observation.kind === 'refresh') ctx.live.memos.refreshMemo.set(entry.id, observation.number, { sha: observation.headRefOid, count: observation.count })
        else if (observation.kind === 'refresh-stuck') ctx.live.memos.refreshMemo.clear(entry.id, observation.number)
        else if (observation.kind === 'cycle-cap') ctx.telemetry.track('budget_gate_hit', { gate: 'review_cycle_cap' })
      }
      if (result.comment?.kind === 'applied') commentPosted = true
      pushObserved(state, {
        kind: observation.kind,
        number: observation.number,
        itemKind: observation.itemKind,
        at,
        outcome: observationOutcomeOf(result.labels),
        comment: result.comment === null ? 'none' : result.comment.kind === 'applied' ? 'posted' : 'failed',
      })
    } catch {
      state.observedWriteAt.set(observation.number, at)
      pushObserved(state, { kind: observation.kind, number: observation.number, itemKind: observation.itemKind, at, outcome: 'failed', comment: 'none' })
    }
  }
  ctx.live.watcher.republish()
  if (commentPosted) requestRead(ctx, entry.id)
}
