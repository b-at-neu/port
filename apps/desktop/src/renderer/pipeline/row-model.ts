// Pure per-row helpers for the Board's TicketRow and detail pane. Action
// state is passed in explicitly rather than read from a module global.
import { OPERATOR_DECISIONS } from '@/types/actions'
import type { ActionAvailability, OperatorAction, OperatorDecision } from '@/types/actions'
import { waitsOnYou } from '@/renderer/pipeline/needs-you'
import type { BoardItemRow, LiveStage } from '@/types/board'
import { operatorJoinedOf as operatorJoinedOfRecords } from '@/renderer/pipeline/stage-links'
import type { DispatchRecord } from '@/types/dispatch'
import type { AttachedAgent, AttachedSession } from '@/types/state'
import type { PhaseTone } from '@/types/components'
import { phaseTone } from '@/renderer/pipeline/phase-model'
import { dispatchedStageName, needsYouKindOf, stageNameOf } from '@/utils/pipeline/stages'
import { mergeFirstLabel } from '@/renderer/pipeline/stack-copy'
import type { ItemActionState, RowHeld, StageLinkTarget } from '@/types/board'
import { actionRefusalNote, actionResultCopy, AUTO_APPROVING_PHASE_LABEL, DECISION_BUTTON_LABELS, decisionRefusalNote, heldDetailLabel, moveResultOf, NEEDS_YOU_PHASE_LABEL, OPEN_PR_LABEL, REFRESHING_PHASE_LABEL, STATUS_WORDS, WAITING_PHASE_LABEL } from '@/renderer/pipeline/copy'

export interface HeldBadge {
  readonly category: 'stage' | 'waiting' | 'refreshing' | 'needs-you'
  readonly label: string | null
  readonly tone: PhaseTone | null
  readonly detail: string | null
}

/** Maps the first tick-hold reason to the category, label, tone override and beside detail the pill and card render. `null` for no held entries. */
export function heldBadgeOf(held: RowHeld | null): HeldBadge | null {
  if (held === null) return null
  const first = held.entries[0]
  if (first === undefined) return null
  const detail = heldDetailLabel(first)
  switch (first.reason) {
    case 'unowned':
    case 'other-operator':
    case 'session-required':
      return { category: 'stage', label: null, tone: null, detail }
    case 'stackable':
    case 'contended':
    case 'check-hold':
    case 'integration-red':
    case 'mergeability-unknown':
      return { category: 'waiting', label: WAITING_PHASE_LABEL, tone: null, detail }
    case 'conflicting':
    case 'integration-green':
      return held.owner === 'app'
        ? { category: 'refreshing', label: REFRESHING_PHASE_LABEL, tone: { palette: 'refresh', fill: 'active', pulse: false }, detail: null }
        : { category: 'waiting', label: WAITING_PHASE_LABEL, tone: null, detail: null }
    case 'cycle-cap':
    case 'zero-diff':
      return { category: 'needs-you', label: NEEDS_YOU_PHASE_LABEL, tone: { palette: 'needs-you', fill: 'active', pulse: false }, detail }
  }
}

// `waitingOnYou` mirrors board/sections.ts's own waiting-on-you predicate, so a row's
// section and its pulse can never disagree.
export function phaseToneFor(row: BoardItemRow): PhaseTone {
  const status = row.displayStatus.status
  const badge = heldBadgeOf(row.held)
  if (badge?.tone != null) return badge.tone
  return phaseTone({
    view: row.view,
    active: status === 'in-flight',
    waitingOnYou: waitsOnYou(row),
    operatorNeeded: status === 'interrupted' || status === 'stalled',
  })
}

/** A live stage session exists but the label still says the item is only queued — the `Dispatched` window before the agent's first label swap. */
export function isDispatchedRow(row: BoardItemRow): boolean {
  return row.liveStage !== null && row.item.status === 'waiting'
}

/** Hold ends a live session, so only then does it ask first; with nothing live Resume reverses it. */
export function holdNeedsConfirm(row: BoardItemRow): row is BoardItemRow & { readonly liveStage: LiveStage } {
  return row.liveStage !== null
}

export function phaseLabelFor(row: BoardItemRow): string {
  const status = row.displayStatus.status
  if (status === 'interrupted' || status === 'stalled') return STATUS_WORDS[status]
  if (row.autoApproving) return AUTO_APPROVING_PHASE_LABEL
  if (row.stack !== null && row.stack.mergeOrder !== null) return mergeFirstLabel(row.stack)
  if (row.liveStage !== null && isDispatchedRow(row)) return dispatchedStageName(row.view, row.liveStage.agent)
  const badge = heldBadgeOf(row.held)
  if (badge?.label != null) return badge.label
  return stageNameOf(row.view)
}

/** Every (number, kind) the row's ticket answers to — its issue and its pull request. */
export function stageTargetsOf(row: BoardItemRow): readonly StageLinkTarget[] {
  return [row.ticket.issue, row.ticket.pullRequest].filter((member) => member !== null).map((member) => ({ number: member.number, kind: member.kind }))
}

/** The key a row is selected, navigated and linked by — the Board list and the kanban must agree on it. */
export function rowKey(row: BoardItemRow): string {
  return `${row.item.repoId}:${String(row.ticket.ref.number)}`
}

/** `stage-links.ts`'s own `operatorJoinedOf`, re-exported for the row — `true` when any dispatch record for this ticket carries an operator join. */
export function operatorJoinedOf(records: readonly DispatchRecord[], row: BoardItemRow): boolean {
  return operatorJoinedOfRecords(records, stageTargetsOf(row))
}

export function agentSummaryOf(agents: readonly AttachedAgent[], sessions: readonly AttachedSession[]): string | null {
  const agent = agents.find((a) => a.activity !== 'dormant') ?? agents[0]
  if (agent) {
    const idleS = Math.round(agent.idleMs / 1000)
    const label = agent.stage ?? agent.agentType
    return agent.activity === 'active' ? `${label} · ${agent.model ?? 'unknown model'} · active ${idleS}s ago` : `${label} hasn't been active in a while.`
  }
  const session = sessions.find((s) => s.role === 'implement')
  if (session) {
    const idleS = Math.round(session.idleMs / 1000)
    return session.activity === 'active' ? `implementation session · active ${idleS}s ago` : 'implementation session · idle'
  }
  return null
}

export function decisionNoteFor(row: BoardItemRow): string | null {
  for (const decision of OPERATOR_DECISIONS) {
    const availability = row.decisions[decision]
    if (!availability.available && (availability.reason === 'rebase-decisions' || availability.reason === 'agent-live')) {
      return decisionRefusalNote(availability.reason, row.ticket.ref.number)
    }
  }
  return null
}

export function ownershipNoteFor(actions: Readonly<Record<OperatorAction, ActionAvailability>>, item: { readonly number: number; readonly assignees: readonly string[] }): string | null {
  for (const action of ['hold', 'resume'] as const) {
    const availability = actions[action]
    if (!availability.available && (availability.reason === 'not-owned' || availability.reason === 'viewer-unknown')) {
      return actionRefusalNote(availability.reason, item)
    }
  }
  return null
}

export function stopAttachedAgentNote(row: BoardItemRow): string | null {
  const agent = row.item.agents[0]
  const name = agent !== undefined ? (agent.stage ?? agent.agentType) : (row.item.sessions.find((s) => s.role === 'implement') !== undefined ? 'implementation session' : null)
  if (name === null) return null
  const n = String(row.ticket.ref.number)
  return `A ${name} is attached to #${n}. This app didn't dispatch it, so it can't stop it — stop it in the session that did, or run stop #${n} in the cockpit.`
}

export function actionNoteFor(row: BoardItemRow, state: ItemActionState | undefined): string | null {
  if (state?.kind === 'result') {
    const base = actionResultCopy({
      action: state.action,
      number: row.ticket.ref.number,
      currentStageName: stageNameOf(row.view),
      result: state.result,
      now: new Date(),
    })
    if (state.action === 'hold' && moveResultOf(state.result) === 'moved') {
      const attached = stopAttachedAgentNote(row)
      return attached !== null ? `${base} ${attached}` : base
    }
    return base
  }
  return ownershipNoteFor(row.actions, { number: row.ticket.ref.number, assignees: row.item.assignees })
}

type NextAction =
  | { readonly kind: 'open-pr'; readonly label: string; readonly url: string }
  | { readonly kind: 'decision'; readonly label: string; readonly decision: OperatorDecision }

// First hit wins: open a ready-to-merge pull request, then the first available decision.
export function nextActionFor(row: BoardItemRow): NextAction | null {
  const kind = needsYouKindOf(row.view, false)
  if (kind === 'ready-to-merge' && (row.stack === null || row.stack.mergeOrder === null)) {
    return { kind: 'open-pr', label: OPEN_PR_LABEL, url: row.item.url }
  }
  for (const decision of OPERATOR_DECISIONS) {
    const availability = row.decisions[decision]
    if (availability.available) return { kind: 'decision', label: DECISION_BUTTON_LABELS[decision], decision }
  }
  return null
}
