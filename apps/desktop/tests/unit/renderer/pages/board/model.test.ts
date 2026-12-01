import { describe, expect, it } from 'vitest'
import { OPERATOR_ACTIONS, OPERATOR_DECISIONS } from '@/types/actions'
import type { ActionAvailability, DecisionAvailability, OperatorAction, OperatorDecision, OverrideAvailability } from '@/types/actions'
import type { BlockedOn, BoardItemRow, RowHeld } from '@/types/board'
import type { Ticket } from '@/types/ticket'
import type { TickHeld } from '@/types/tick'
import type { Stage, Status } from '@/utils/pipeline/ticket'
import { ticketIndex } from '@/utils/tickets/ticket'
import { ticketViewOfItem } from '@/utils/pipeline/stages'
import type { TicketView } from '@/utils/pipeline/stages'
import { holdReasonsOf, paneControlsOf } from '@/renderer/pages/board/model'
import { reconciledItem } from '../../../../support/board-snapshot'
import { queuedAt, ticketAt } from '../../../../support/tickets'

const NO_ACTIONS = Object.fromEntries(OPERATOR_ACTIONS.map((a): [OperatorAction, ActionAvailability] => [a, { available: false, reason: 'not-applicable' }])) as Record<OperatorAction, ActionAvailability>
const NO_DECISIONS = Object.fromEntries(OPERATOR_DECISIONS.map((d): [OperatorDecision, DecisionAvailability] => [d, { available: false, reason: 'not-applicable' }])) as Record<OperatorDecision, DecisionAvailability>

const BLOCKED: BlockedOn = { dependencies: null, session: null, comment: null }

function tickHeld(reason: TickHeld['reason']): TickHeld {
  return { number: 1, kind: 'issue', stage: 'plan', reason, contention: null, escalation: null }
}

function held(...reasons: TickHeld['reason'][]): RowHeld {
  return { entries: reasons.map(tickHeld), owner: 'app' }
}

interface Overrides {
  readonly stage?: Stage
  readonly status?: Status
  readonly kind?: 'issue' | 'pull-request'
  readonly blockedOn?: BlockedOn
  readonly autoApproving?: boolean
  readonly held?: RowHeld
  readonly actions?: Partial<Record<OperatorAction, ActionAvailability>>
  readonly override?: OverrideAvailability
  readonly decisions?: Partial<Record<OperatorDecision, DecisionAvailability>>
}

function row(overrides: Overrides): BoardItemRow {
  const item = reconciledItem({ number: 1, ...(overrides.kind === undefined ? {} : { kind: overrides.kind }), ticket: ticketAt(overrides.stage ?? 'plan', overrides.status ?? queuedAt('new'), { ticket: 1 }) })
  return {
    item,
    ticket: ticketIndex([item], '#').tickets[0] as Ticket,
    view: ticketViewOfItem(item) as TicketView,
    displayStatus: { status: 'waiting', staleGithub: false, githubAgeMs: null },
    liveStage: null,
    actions: { ...NO_ACTIONS, ...overrides.actions },
    override: overrides.override ?? { available: false, reason: 'not-applicable' },
    decisions: { ...NO_DECISIONS, ...overrides.decisions },
    viewer: null,
    autoApproving: overrides.autoApproving ?? false,
    blockedOn: overrides.blockedOn ?? null,
    stack: null,
    held: overrides.held ?? null,
  }
}

const PLAN_APPROVAL: Status = { kind: 'waiting-on-you', gate: 'plan-approval', detail: '' }
const heldOn = (on: 'paused' | 'contention'): Status => ({ kind: 'held', on, detail: '' })

describe('holdReasonsOf', () => {
  const cases: readonly { name: string; row: BoardItemRow; expected: readonly string[] }[] = [
    { name: 'nothing held', row: row({}), expected: [] },
    { name: 'blocked', row: row({ blockedOn: BLOCKED }), expected: ['blocked'] },
    { name: 'plan approval', row: row({ status: PLAN_APPROVAL }), expected: ['waiting:plan-approval'] },
    { name: 'plan approval while auto-approving', row: row({ status: PLAN_APPROVAL, autoApproving: true }), expected: [] },
    { name: 'held paused with a tick entry', row: row({ status: heldOn('paused'), held: held('cycle-cap') }), expected: ['held:paused', 'tick'] },
    { name: 'held on contention with a tick entry', row: row({ status: heldOn('contention'), held: held('contended') }), expected: ['tick'] },
    { name: 'held on contention with a blind report', row: row({ status: heldOn('contention') }), expected: ['held:contention'] },
    { name: 'several tick entries in report order', row: row({ held: held('cycle-cap', 'conflicting', 'contended') }), expected: ['tick', 'tick', 'tick'] },
    { name: 'blocked with a tick entry', row: row({ blockedOn: BLOCKED, held: held('conflicting') }), expected: ['blocked', 'tick'] },
  ]

  it.each(cases)('$name', ({ row: input, expected }) => {
    const reasons = holdReasonsOf(input).map((reason) => (reason.kind === 'waiting' ? `waiting:${reason.gate}` : reason.kind === 'held' ? `held:${reason.on}` : reason.kind))
    expect(reasons).toEqual(expected)
  })
})

const AVAILABLE: ActionAvailability = { available: true, plan: { move: null, addAssignees: [] } }
const CONTEXT: DecisionAvailability = { available: true, context: { cyclesUsed: 1, cap: 2 } }
const SOME_TARGETS: OverrideAvailability = { available: true, targets: ['plan', 'review'], addAssignees: [] }

describe('paneControlsOf', () => {
  const none = { toggle: null, overrideTargets: [], refresh: false, decision: null }
  const cases: readonly { name: string; row: BoardItemRow; expected: Partial<ReturnType<typeof paneControlsOf>> }[] = [
    { name: 'nothing available', row: row({}), expected: {} },
    { name: 'hold available', row: row({ actions: { hold: AVAILABLE } }), expected: { toggle: 'hold' } },
    { name: 'resume wins over hold', row: row({ actions: { hold: AVAILABLE, resume: AVAILABLE } }), expected: { toggle: 'resume' } },
    { name: 'override with targets', row: row({ override: SOME_TARGETS }), expected: { overrideTargets: ['plan', 'review'] } },
    { name: 'override refused', row: row({ override: { available: false, reason: 'not-applicable' } }), expected: {} },
    { name: 'refresh available', row: row({ actions: { refresh: AVAILABLE } }), expected: { refresh: true } },
    { name: 'issue at plan review', row: row({ status: PLAN_APPROVAL }), expected: { decision: { kind: 'review-plan' } } },
    { name: 'plan review while auto-approving', row: row({ status: PLAN_APPROVAL, autoApproving: true }), expected: {} },
    { name: 'pull request at plan review', row: row({ status: PLAN_APPROVAL, kind: 'pull-request' }), expected: {} },
    { name: 'unblock and grant both available', row: row({ decisions: { unblock: CONTEXT, grant: CONTEXT } }), expected: { decision: { kind: 'decision', decision: 'unblock' } } },
    { name: 'only grant', row: row({ decisions: { grant: CONTEXT } }), expected: { decision: { kind: 'decision', decision: 'grant' } } },
  ]

  it.each(cases)('$name', ({ row: input, expected }) => {
    expect(paneControlsOf(input)).toEqual({ ...none, ...expected })
  })
})
