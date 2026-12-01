// The Board's tick detail copy — one switch per union, so a new variant is a compile error.
import type { DispatchOwner, RunStatesSnapshot } from '@/types/dispatch'
import { STAGE_TABLE, stageNameOf } from '@/utils/pipeline/stages'
import type { TicketView } from '@/utils/pipeline/stages'
import type { TickActionable, TickClaim, TickObservation, TickReport } from '@/types/tick'
import { heldDetailCopy } from '@/renderer/pipeline/copy'

/** `null` unless the run-state store can't be read — the transient `unread` state needs no banner. The full path stays reachable in the sentence itself. */
export function storeBannerCopy(store: RunStatesSnapshot['store']): string | null {
  if (store.kind !== 'unreadable') return null
  return `Every pipeline is stopped — pipeline-state.json can't be read (${store.message}). Fix or delete ${store.path}, then run each repository again.`
}

/** "Actionable detail, approaching the cap" (plan's own **UX states**) —
 *  `null` when this candidate carries no cycle count (every agent but
 *  `revise`/`review`), so a pull request's own cycle position is visible on
 *  hover the moment it enters the loop, not only once it nears the cap. */
export function cycleDetailCopy(actionable: TickActionable): string | null {
  if (actionable.cycle === null) return null
  return `#${String(actionable.number)} ${actionable.agent} — cycle ${String(actionable.cycle.count)} of ${String(actionable.cycle.cap)}.`
}

/** "Unchecked detail" (plan's own **UX states**) — the one testing step
 *  this app must never let a warning fall silent for, since dispatching a
 *  plan with no claimed-file fence is exactly the case an operator may want
 *  to look at. */
export function uncheckedDetailCopy(actionable: TickActionable): string {
  return `#${String(actionable.number)} has no file list in its plan — dispatching unchecked.`
}

/** `owner` defaults to `'none'`, the same direction as `heldDetailCopy`.
 *  `null` for the two non-stall classes — never called for them in
 *  `buildTickStrip` below, but the switch stays exhaustive so a new
 *  `TickClaimClass` member is a compile error here too. While this app owns
 *  dispatch, a `stalled-confirmed` claim with a `retryKey` is one it is
 *  about to reset itself (#292's own liveness-reset write), not one an
 *  operator must retry by hand — plan's own **UX states**, "Tick strip
 *  hover". */
export function stalledDetailCopy(claim: TickClaim, owner: DispatchOwner = 'none'): string | null {
  const n = String(claim.number)
  const name = STAGE_TABLE[claim.stage].running.name
  switch (claim.class) {
    case 'stalled-confirmed': {
      if (!claim.retryable) return `#${n} ${name} — no claim, and this app dispatched it.`
      return owner === 'app'
        ? `#${n} ${name} — no agent, and this app dispatched it. Queueing it again.`
        : `#${n} ${name} — no claim, and this app dispatched it. Retry queues it again.`
    }
    case 'no-record':
      return `#${n} ${name} — no claim, and this app didn't dispatch it, so it can't tell.`
    case 'suspect':
      return `#${n} ${name} — no claim yet. Confirming next tick.`
    case 'capped':
      return `#${n} ${name} — stalled again after this app already reset it once. Reporting only.`
    case 'matched':
    case 'session-required':
    case 'interrupted':
      return null
  }
}

/** Where an adopted hand-back lands the ticket, keyed `<agent>:<token>`. */
const ADOPTED_LANDING: Readonly<Record<string, TicketView>> = {
  'plan:plan-written': { stage: 'plan', status: { kind: 'waiting-on-you', gate: 'plan-approval' } },
  'impl:pr-opened': { stage: 'review', status: { kind: 'queued', reason: 'new' } },
  'review:approved': { stage: 'merge', status: { kind: 'queued', reason: 'new' } },
  'review:needs-revision': { stage: 'revise', status: { kind: 'queued', reason: 'changes-requested' } },
  'revise:revised': { stage: 'review', status: { kind: 'queued', reason: 'new' } },
}

function adoptedPhaseName(observation: Extract<TickObservation, { readonly kind: 'adopt' }>): string {
  const landing = ADOPTED_LANDING[`${observation.agent}:${observation.handback.token}`]
  return landing === undefined ? 'its next stage' : stageNameOf(landing)
}

/** #292: hover detail for the one report-only observation kind —
 *  `refresh-deferred` — which never becomes an `ObservationRecord` write
 *  (`main/pipeline/tick/dispatchable.ts`'s `observableFrom` excludes it), so this is
 *  the only place it is ever rendered. `null` for every write-bearing kind,
 *  which already has its own held/stalled detail line above; the switch
 *  stays exhaustive so a new `TickObservationKind` member is a compile error
 *  here too (plan's own **UX states**, "Tick strip hover"). */
export function observationDetailCopy(observation: TickObservation): string | null {
  const n = String(observation.number)
  switch (observation.kind) {
    case 'refresh-deferred':
      return `#${n} conflicts too — refreshes are capped this poll; it goes next.`
    case 'adopt':
      return `#${n} already finished on GitHub — moving it to ${adoptedPhaseName(observation)}.`
    case 'rerun-checks':
      return `#${n} retrying ${observation.runs.map((run) => run.check).join(', ')} on the reviewed head before reviewing again.`
    case 'stack-link':
      return `#${n} linking into a GitHub stack above #${String(observation.base)}.`
    case 'liveness-reset':
    case 'cycle-cap':
    case 'zero-diff':
    case 'integration-red':
    case 'refresh':
    case 'refresh-stuck':
    case 'withdraw-approval':
    case 'plan-missing':
    case 'stack-base':
      return null
  }
}

/** The same five sources, narrowed to one item — the Board's detail pane's
 *  own "Held" section (plan's own **UX states**: "this item's held, stalled,
 *  unchecked and cycle detail lines from its repo's tick report, omitted
 *  when there are none"). */
export function itemDetailLines(report: TickReport, number: number, owner: DispatchOwner): readonly string[] {
  if (report.blind !== null) return []
  return [
    ...report.held.filter((h) => h.number === number).map((h) => heldDetailCopy(h, owner)),
    ...report.actionable.filter((a) => a.number === number && a.unchecked).map(uncheckedDetailCopy),
    ...report.actionable.filter((a) => a.number === number).map(cycleDetailCopy),
    ...report.claims.filter((c) => c.number === number).map((c) => stalledDetailCopy(c, owner)),
    ...report.observations.filter((o) => o.number === number).map(observationDetailCopy),
  ].filter((d): d is string => d !== null)
}
