// What each Needs you row offers, where a click goes, and how each write's result reads.
import type { ItemActionResult, ItemOverrideResult, OverrideStage } from '@/types/actions'
import type { NeedsYouItem } from '@/types/board'
import type { SessionKey } from '@/types/hosting'
import type { ActionInput } from '@/types/ipc'
import type { HeldForceDispatchResult, StackRetryLinkResult } from '@/types/dispatch'
import type { InterruptedStage, StageDiscardResult, StageRestartResult, StageResumeResult } from '@/types/stage'
import type { ActionToast } from '@/types/toast'
import { createElement } from 'react'
import type { ConfirmSpec } from '@/renderer/components/confirm-dialog'
import { LeftoverChanges } from '@/renderer/actions/leftover/changes'
import { DISCARD_LEFTOVER_FOREIGN, DISCARD_LEFTOVER_LABEL, discardLeftoverLive } from '@/renderer/actions/leftover/copy'
import type { openDecision } from '@/renderer/actions/decision/controller'
import { DECISION_BUTTON_LABELS, actionResultCopy, moveResultOf } from '@/renderer/pipeline/copy'
import { ticketViewOfItem } from '@/utils/pipeline/stages'
import { primaryLine } from '@/renderer/session/permission/copy'
import {
  ACTION_LABELS,
  DECISION_REFUSAL_COPY,
  DISCARD_DESCRIPTION,
  NOT_RUNNING_REPO_REASON,
  NO_SESSION_ID_REASON,
  OPEN_SESSION_LABEL,
  REFRESH_LABEL,
  RESTART_CONFIRM_LABEL,
  UNREADABLE_STATE_REASON,
  discardFailedTitle,
  discardTitle,
  discardedTitle,
  forceDispatchedTitle,
  labelActionDoneTitle,
  labelActionFailedTitle,
  labelOf,
  notHeldTitle,
  noLeftoverTitle,
  notOwnedTitle,
  notTrackedAsInterrupted,
  overrideRestartDescription,
  overrideRestartTitle,
  overrideRestartedTitle,
  resumeAllDisabledReason,
  resumeAllToast,
  resumeAtCapacityTitle,
  resumeNoSessionIdTitle,
  resumeStartFailedTitle,
  resumedTitle,
  restartDescription,
  restartDirtyTitle,
  restartLabelRefusedTitle,
  restartRemoveFailedTitle,
  restartTitle,
  restartedTitle,
  refreshedToast,
  stackLinkNotFailedTitle,
  stackLinkNotOwnedTitle,
  stackLinkRetriedTitle,
  ticketRef,
} from '@/renderer/pages/needs-you/copy'

type NeedsYouActionKind = 'review-plan' | 'open' | 'unblock' | 'grant' | 'override' | 'hold' | 'refresh' | 'answer' | 'resume' | 'resume-all' | 'force' | 'retry-link' | 'copy-path' | 'discard' | 'discard-leftover'

export interface NeedsYouAction {
  readonly label: string
  readonly kind: NeedsYouActionKind
  readonly disabledReason: string | null
  readonly secondaryLabel?: string
  readonly secondaryDisabledReason?: string | null
}

type KindOf<K extends NeedsYouItem['kind']> = Extract<NeedsYouItem, { readonly kind: K }>

const STALE_AFTER_MS = 5 * 60_000

function readyToMergeAction(item: KindOf<'ready-to-merge'>): NeedsYouAction {
  const open = { label: ACTION_LABELS.openPr, kind: 'open', disabledReason: null } as const
  const revise = item.row.decisions.revise
  if (revise.available) return { ...open, secondaryLabel: DECISION_BUTTON_LABELS.revise, secondaryDisabledReason: null }
  if (revise.reason === 'not-applicable') return open
  return { ...open, secondaryLabel: DECISION_BUTTON_LABELS.revise, secondaryDisabledReason: DECISION_REFUSAL_COPY[revise.reason] }
}

function unblockAction(item: KindOf<'needs-human' | 'blocked'>): NeedsYouAction {
  const decision = item.matchedRow?.decisions.unblock
  if (decision === undefined) return { label: ACTION_LABELS.unblock, kind: 'unblock', disabledReason: UNREADABLE_STATE_REASON }
  return { label: ACTION_LABELS.unblock, kind: 'unblock', disabledReason: decision.available ? null : DECISION_REFUSAL_COPY[decision.reason] }
}

function heldAction(item: KindOf<'held'>): NeedsYouAction {
  if (item.held.reason === 'conflicting') return { label: REFRESH_LABEL, kind: 'refresh', disabledReason: null }
  if (item.held.reason === 'cycle-cap') {
    const decision = item.matchedRow?.decisions.grant
    const disabledReason = decision === undefined ? UNREADABLE_STATE_REASON : decision.available ? null : DECISION_REFUSAL_COPY[decision.reason]
    return { label: DECISION_BUTTON_LABELS.grant, kind: 'grant', disabledReason, secondaryLabel: ACTION_LABELS.openPr, secondaryDisabledReason: null }
  }
  if (item.held.reason === 'contended') return { label: ACTION_LABELS.dispatchAnyway, kind: 'force', disabledReason: item.owner === 'app' ? null : NOT_RUNNING_REPO_REASON }
  return { label: ACTION_LABELS.openTicket, kind: 'open', disabledReason: null }
}

function resumeAllAction(item: KindOf<'usage-limit'>, now: Date): NeedsYouAction {
  const waiting = item.resetsAt !== null && Date.parse(item.resetsAt) > now.getTime()
  return { label: ACTION_LABELS.resumeAll, kind: 'resume-all', disabledReason: waiting && item.resetsAt !== null ? resumeAllDisabledReason(item.resetsAt) : null }
}

/** The stage a stalled row's own override restarts, or `null` when its stage is not one an override can target (a refresh). */
function restartStageOf(item: NeedsYouItem): OverrideStage | null {
  const override = item.matchedRow?.override
  const stage = item.matchedRow?.view.stage
  if (override === undefined || !override.available) return null
  return override.targets.find((target) => target === stage) ?? null
}

function stalledAction(item: NeedsYouItem): NeedsYouAction {
  return restartStageOf(item) === null ? { label: ACTION_LABELS.hold, kind: 'hold', disabledReason: null } : { label: ACTION_LABELS.restart, kind: 'override', disabledReason: null }
}

function interruptedAction(item: KindOf<'stage-interrupted'>): NeedsYouAction {
  return { label: ACTION_LABELS.resume, kind: 'resume', disabledReason: item.interrupted.claudeSessionId === null ? NO_SESSION_ID_REASON : null, secondaryLabel: ACTION_LABELS.restart }
}

export function actionFor(item: NeedsYouItem, now: Date = new Date()): NeedsYouAction {
  switch (item.kind) {
    case 'plan-review':
      return { label: ACTION_LABELS.reviewPlan, kind: 'review-plan', disabledReason: null }
    case 'ready-to-merge':
      return readyToMergeAction(item)
    case 'needs-human':
    case 'blocked':
      return unblockAction(item)
    case 'budget':
      return { label: ACTION_LABELS.openTicket, kind: 'open', disabledReason: null }
    case 'held':
      return heldAction(item)
    case 'stalled':
      return stalledAction(item)
    case 'stage-question':
      return { label: ACTION_LABELS.answer, kind: 'answer', disabledReason: null }
    case 'flow-waiting':
    case 'session-permission':
      return { label: OPEN_SESSION_LABEL, kind: 'open', disabledReason: null }
    case 'stage-approval':
      return { label: ACTION_LABELS.review, kind: 'open', disabledReason: null }
    case 'stage-interrupted':
      return interruptedAction(item)
    case 'worktree-leftover':
      return { label: ACTION_LABELS.discard, kind: 'discard', disabledReason: null, secondaryLabel: ACTION_LABELS.copyPath, secondaryDisabledReason: null }
    case 'usage-limit':
      return resumeAllAction(item, now)
    case 'half-labelled':
      return { label: ACTION_LABELS.openOnGitHub, kind: 'open', disabledReason: null }
    case 'dispatch-failed':
      if (item.record.leftover !== null && !item.record.leftover.discarded) return { label: DISCARD_LEFTOVER_LABEL, kind: 'discard-leftover', disabledReason: null, secondaryLabel: ACTION_LABELS.openTicket, secondaryDisabledReason: null }
      return { label: ACTION_LABELS.openTicket, kind: 'open', disabledReason: null }
    case 'stack-unlinked':
      return { label: ACTION_LABELS.retryLink, kind: 'retry-link', disabledReason: null, secondaryLabel: ACTION_LABELS.openPr, secondaryDisabledReason: null }
  }
}

type DecisionRequest = Parameters<typeof openDecision>[0]

export type NeedsYouIntent =
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'session'; readonly sessionKey: SessionKey }
  | { readonly kind: 'review-plan'; readonly repoId: NonNullable<NeedsYouItem['repoId']>; readonly number: number }
  | { readonly kind: 'decision'; readonly request: DecisionRequest }
  | { readonly kind: 'expand' }
  | { readonly kind: 'resume'; readonly id: string; readonly number: number }
  | { readonly kind: 'resume-all'; readonly entries: readonly InterruptedStage[] }
  | { readonly kind: 'restart'; readonly id: string }
  | { readonly kind: 'discard'; readonly id: string }
  | { readonly kind: 'discard-leftover'; readonly repoId: NonNullable<NeedsYouItem['repoId']>; readonly path: string }
  | { readonly kind: 'copy-path'; readonly path: string; readonly label: string }
  | { readonly kind: 'force'; readonly repoId: NonNullable<NeedsYouItem['repoId']>; readonly number: number }
  | { readonly kind: 'retry-link'; readonly repoId: NonNullable<NeedsYouItem['repoId']>; readonly number: number }
  | { readonly kind: 'label'; readonly action: 'hold' | 'refresh'; readonly input: ActionInput<'item.action'>; readonly shown: string }
  | { readonly kind: 'override'; readonly input: ActionInput<'item.override'> }

function decisionIntent(item: NeedsYouItem, decision: 'unblock' | 'grant' | 'revise'): NeedsYouIntent | null {
  const row = item.kind === 'ready-to-merge' ? item.row : item.matchedRow
  if (row === null || item.repoId === null || item.number === null) return null
  const availability = row.decisions[decision]
  if (!availability.available) return null
  return { kind: 'decision', request: { repoId: item.repoId, number: item.number, decision, expected: ticketViewOfItem(row.item), context: availability.context } }
}

function labelIntent(item: NeedsYouItem, action: 'hold' | 'refresh'): NeedsYouIntent | null {
  if (item.repoId === null || item.number === null) return null
  const kind = item.matchedRow?.item.kind ?? 'pull-request'
  const expected = item.matchedRow === null ? null : ticketViewOfItem(item.matchedRow.item)
  return { kind: 'label', action, input: { repoId: item.repoId, kind, number: item.number, action, expected }, shown: shownNumberOf(item) }
}

function overrideIntent(item: NeedsYouItem): NeedsYouIntent | null {
  const to = restartStageOf(item)
  if (item.repoId === null || item.number === null || item.matchedRow === null || to === null) return null
  return { kind: 'override', input: { repoId: item.repoId, kind: item.matchedRow.item.kind, number: item.number, to, expected: ticketViewOfItem(item.matchedRow.item) } }
}

/** The second line and `+N −N` a row shows beside its lead — only an edit approval carries either. */
export function rowExtrasOf(item: NeedsYouItem): { readonly note: string | null; readonly counts: { readonly additions: number; readonly deletions: number } | null } {
  if (item.kind === 'stage-approval') return { note: item.agentReason, counts: item.counts }
  if (item.kind === 'flow-waiting') return { note: item.subject, counts: null }
  return { note: null, counts: null }
}

function shownNumberOf(item: NeedsYouItem): string {
  return String(item.ticket?.number ?? item.number)
}

function copyPathIntent(item: KindOf<'worktree-leftover'>): NeedsYouIntent {
  return { kind: 'copy-path', path: item.interrupted.worktree.path, label: labelOf(item) }
}

/** The primary click's intent, or `null` when the action is disabled or has nothing to act on. */
export function intentOf(item: NeedsYouItem, now: Date = new Date()): NeedsYouIntent | null {
  const action = actionFor(item, now)
  if (action.disabledReason !== null) return null
  switch (action.kind) {
    case 'review-plan':
      return item.repoId !== null && item.number !== null ? { kind: 'review-plan', repoId: item.repoId, number: item.number } : null
    case 'unblock':
    case 'grant':
      return decisionIntent(item, action.kind)
    case 'open':
      if (item.kind === 'flow-waiting' || item.kind === 'session-permission' || item.kind === 'stage-approval') return { kind: 'session', sessionKey: item.sessionKey }
      return item.url === null ? null : { kind: 'url', url: item.url }
    case 'answer':
      return { kind: 'expand' }
    case 'resume':
      return item.kind === 'stage-interrupted' ? { kind: 'resume', id: item.interrupted.id, number: item.interrupted.number } : null
    case 'resume-all':
      return item.kind === 'usage-limit' ? { kind: 'resume-all', entries: item.entries } : null
    case 'discard':
      return item.kind === 'worktree-leftover' ? { kind: 'discard', id: item.interrupted.id } : null
    case 'discard-leftover':
      return item.kind === 'dispatch-failed' && item.record.leftover !== null && item.repoId !== null ? { kind: 'discard-leftover', repoId: item.repoId, path: item.record.leftover.path } : null
    case 'copy-path':
      return item.kind === 'worktree-leftover' ? copyPathIntent(item) : null
    case 'force':
      return item.kind === 'held' && item.repoId !== null && item.number !== null ? { kind: 'force', repoId: item.repoId, number: item.number } : null
    case 'retry-link':
      return item.kind === 'stack-unlinked' && item.repoId !== null && item.number !== null ? { kind: 'retry-link', repoId: item.repoId, number: item.number } : null
    case 'override':
      return overrideIntent(item)
    case 'hold':
    case 'refresh':
      return labelIntent(item, action.kind)
  }
}

/** Restart, Deny, Open PR on a cycle-capped held row, or the revise decision. */
export function secondaryIntentOf(item: NeedsYouItem, now: Date = new Date()): NeedsYouIntent | null {
  const action = actionFor(item, now)
  if (action.secondaryLabel === undefined || action.secondaryDisabledReason != null) return null
  switch (item.kind) {
    case 'stage-interrupted':
      return action.kind === 'resume' ? { kind: 'restart', id: item.interrupted.id } : null
    case 'worktree-leftover':
      return copyPathIntent(item)
    case 'held':
      return action.kind === 'grant' && item.url !== null ? { kind: 'url', url: item.url } : null
    case 'ready-to-merge':
      return decisionIntent(item, 'revise')
    case 'stack-unlinked':
      return item.url === null ? null : { kind: 'url', url: item.url }
    case 'dispatch-failed':
      return action.kind === 'discard-leftover' && item.url !== null ? { kind: 'url', url: item.url } : null
    default:
      return null
  }
}

export function hasDetail(item: NeedsYouItem): boolean {
  switch (item.kind) {
    case 'held':
      return item.held.reason === 'contended' && item.held.contention !== null
    case 'usage-limit':
    case 'stage-question':
    case 'dispatch-failed':
      return true
    case 'stack-unlinked':
      return item.failure.cause === 'write-failed'
    case 'worktree-leftover':
      return true
    case 'session-permission':
      return primaryLine(item.permission.toolName, item.permission.input, item.root) !== null
    default:
      return false
  }
}

export function emptyStateOf(state: { readonly dismissedCount: number; readonly dismissedShown: boolean }): 'show-dismissed' | 'nothing' {
  return state.dismissedCount > 0 && !state.dismissedShown ? 'show-dismissed' : 'nothing'
}

/** The age in ms once the data is more than five minutes old, otherwise `null`. */
export function staleForMs(dataUpdatedAt: number, now: Date): number | null {
  if (dataUpdatedAt <= 0) return null
  const age = now.getTime() - dataUpdatedAt
  return age > STALE_AFTER_MS ? age : null
}

export function findInterrupted(items: readonly NeedsYouItem[], id: string): InterruptedStage | undefined {
  for (const item of items) if (item.kind === 'stage-interrupted' && item.interrupted.id === id) return item.interrupted
  return undefined
}

export function findLeftover(items: readonly NeedsYouItem[], id: string): InterruptedStage | undefined {
  for (const item of items) if (item.kind === 'worktree-leftover' && item.interrupted.id === id) return item.interrupted
  return undefined
}

export function discardConfirm(leftover: InterruptedStage | undefined): ConfirmSpec {
  const description = leftover === undefined ? DISCARD_DESCRIPTION : createElement(LeftoverChanges, { repoId: leftover.repoId, path: leftover.worktree.path })
  return { title: discardTitle(leftover?.number ?? null), description, confirmLabel: ACTION_LABELS.discard, tone: 'destructive' }
}

export function discardToastOf(number: number | null, result: StageDiscardResult): ActionToast {
  switch (result.kind) {
    case 'ok':
      return toast('success', discardedTitle(number))
    case 'worktree-remove-failed':
      return toast('error', discardFailedTitle(number, result.detail))
    case 'live':
      return toast('error', discardLeftoverLive(ticketRef(number)))
    case 'foreign':
      return toast('error', DISCARD_LEFTOVER_FOREIGN)
    case 'not-leftover':
    case 'unknown-stage':
      return toast('info', noLeftoverTitle(number))
  }
}

export function findHeld(items: readonly NeedsYouItem[], repoId: string, number: number): KindOf<'held'> | undefined {
  for (const item of items) if (item.kind === 'held' && item.repoId === repoId && item.number === number) return item
  return undefined
}

function toast(tone: ActionToast['tone'], title: string, action: ActionToast['action'] = null): ActionToast {
  return { tone, title, description: null, action, cancel: null }
}

export function refreshedToastOf(count: number): ActionToast {
  return toast('success', refreshedToast(count))
}

export function restartToastOf(number: number | null, result: StageRestartResult): ActionToast {
  switch (result.kind) {
    case 'ok':
      return toast('success', restartedTitle(number))
    case 'worktree-dirty':
      return toast('error', restartDirtyTitle(number))
    case 'worktree-remove-failed':
      return toast('error', restartRemoveFailedTitle(number, result.message))
    case 'label-refused':
      return toast('error', restartLabelRefusedTitle(number, result.reason))
    case 'unknown-stage':
      return toast('info', notTrackedAsInterrupted(number))
  }
}

export function forceDispatchToastOf(number: number, result: HeldForceDispatchResult): ActionToast {
  switch (result.kind) {
    case 'ok':
      return toast('success', forceDispatchedTitle(number))
    case 'not-held':
      return toast('info', notHeldTitle(number))
    case 'not-owned':
      return toast('error', notOwnedTitle(number))
  }
}

export function retryLinkToastOf(number: number, result: StackRetryLinkResult): ActionToast {
  switch (result.kind) {
    case 'ok':
      return toast('success', stackLinkRetriedTitle(number))
    case 'not-failed':
      return toast('info', stackLinkNotFailedTitle(number))
    case 'not-owned':
      return toast('error', stackLinkNotOwnedTitle(number))
  }
}

export function resumeToastOf(number: number, result: StageResumeResult): ActionToast {
  switch (result.kind) {
    case 'ok':
      return toast('success', resumedTitle(number))
    case 'at-capacity':
      return toast('error', resumeAtCapacityTitle(result.limit))
    case 'no-session-id':
      return toast('error', resumeNoSessionIdTitle(number))
    case 'start-failed':
      return toast('error', resumeStartFailedTitle(number, result.message))
    case 'unknown-stage':
      return toast('info', notTrackedAsInterrupted(number))
  }
}

export function labelActionToastOf(action: 'hold' | 'refresh', shown: string, result: ItemActionResult): ActionToast {
  return result.ok ? toast('success', labelActionDoneTitle(action, shown)) : toast('error', labelActionFailedTitle(action, shown, result.reason))
}

/** The shown ticket number for an override input, which carries the item's own number. */
export function overrideShownOf(items: readonly NeedsYouItem[], repoId: string, number: number): string {
  const item = items.find((candidate) => candidate.repoId === repoId && candidate.number === number)
  return item === undefined ? String(number) : shownNumberOf(item)
}

export function overrideConfirm(shown: string, stageName: string): ConfirmSpec {
  return { title: overrideRestartTitle(shown, stageName), description: overrideRestartDescription(shown), confirmLabel: ACTION_LABELS.restart, tone: 'destructive' }
}

/** Success whenever the state moved; a stale label reads as info with the row action's result line, and a refusal as an error. */
export function overrideToastOf(shown: string, result: ItemOverrideResult, now: Date): ActionToast {
  const moved = moveResultOf(result)
  if (moved === 'moved') return toast('success', overrideRestartedTitle(shown))
  return toast(moved === 'label-stale' ? 'info' : 'error', actionResultCopy({ action: 'hold', number: Number(shown), currentStageName: null, result, now }))
}

export function restartConfirm(interrupted: InterruptedStage | undefined): ConfirmSpec {
  const number = interrupted?.number ?? null
  return { title: restartTitle(interrupted?.agent ?? '', number), description: restartDescription(number), confirmLabel: RESTART_CONFIRM_LABEL, tone: 'destructive' }
}

export interface ResumeTally {
  readonly resumed: number
  readonly attempted: number
  readonly total: number
}

export type ResumeAllStep = { readonly kind: 'continue'; readonly tally: ResumeTally } | { readonly kind: 'stop'; readonly toast: ActionToast }

/** One entry's result folded into the running tally; a full house or a failure stops the loop with the summary. */
export function resumeAllStep(tally: ResumeTally, result: StageResumeResult, number: number): ResumeAllStep {
  switch (result.kind) {
    case 'unknown-stage':
      return { kind: 'continue', tally }
    case 'ok':
      return { kind: 'continue', tally: { ...tally, resumed: tally.resumed + 1, attempted: tally.attempted + 1 } }
    case 'at-capacity':
      return { kind: 'stop', toast: toast('error', resumeAllToast(tally.resumed, tally.total, result.limit, null)) }
    case 'no-session-id':
      return { kind: 'stop', toast: toast('error', resumeAllToast(tally.resumed, tally.total, null, { number, reason: 'it ended before Claude started it' })) }
    case 'start-failed':
      return { kind: 'stop', toast: toast('error', resumeAllToast(tally.resumed, tally.total, null, { number, reason: result.message })) }
  }
}

export function resumeAllDoneToast(tally: ResumeTally): ActionToast {
  return toast('success', resumeAllToast(tally.resumed, tally.attempted, null, null))
}
