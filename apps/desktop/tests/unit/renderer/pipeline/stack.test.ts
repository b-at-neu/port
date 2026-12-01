import { describe, expect, it } from 'vitest'
import { OPERATOR_ACTIONS, OPERATOR_DECISIONS } from '@/types/actions'
import type { ActionAvailability, DecisionAvailability, OperatorAction, OperatorDecision } from '@/types/actions'
import type { BoardItemRow, RowStack } from '@/types/board'
import type { Ticket } from '@/types/ticket'
import type { Stage, Status } from '@/utils/pipeline/ticket'
import type { ReconciledItem } from '@/types/state'
import { ticketViewOfItem } from '@/utils/pipeline/stages'
import type { TicketView } from '@/utils/pipeline/stages'
import { ticketIndex } from '@/utils/tickets/ticket'
import { stackOf } from '@/renderer/pipeline/stack'
import { nextActionFor } from '@/renderer/pipeline/row-model'
import { reconciledItem } from '../../../support/board-snapshot'
import { ticketAt } from '../../../support/tickets'

const NO_ACTIONS = Object.fromEntries(OPERATOR_ACTIONS.map((a): [OperatorAction, ActionAvailability] => [a, { available: false, reason: 'not-applicable' }])) as Record<OperatorAction, ActionAvailability>
const NO_DECISIONS = Object.fromEntries(OPERATOR_DECISIONS.map((d): [OperatorDecision, DecisionAvailability] => [d, { available: false, reason: 'not-applicable' }])) as Record<OperatorDecision, DecisionAvailability>

const RUNNING: Status = { kind: 'running', runId: null }
const WAITING_MERGE: Status = { kind: 'waiting-on-you', gate: 'merge', detail: '' }
const WAITING_ESCALATION: Status = { kind: 'waiting-on-you', gate: 'escalation', detail: '' }

const BASE = 52
const UPPER = 53

function itemAt(number: number, stage: Stage, status: Status, overrides: Partial<ReconciledItem> = {}, stackedOn: number | null = null): ReconciledItem {
  return reconciledItem({
    number,
    url: `https://github.com/o/a/issues/${String(number)}`,
    ticket: ticketAt(stage, status, { ticket: number, stackedOn }),
    ...overrides,
  })
}

function stackFor(upper: ReconciledItem, others: readonly ReconciledItem[]): RowStack | null {
  const index = ticketIndex([upper, ...others], 'ENG')
  const stackedOn = upper.ticket?.stackedOn ?? null
  return stackOf({ record: upper.ticket, view: ticketViewOfItem(upper), base: stackedOn === null ? undefined : index.byNumber.get(stackedOn), prefix: 'ENG' })
}

function rowOf(item: ReconciledItem, stack: RowStack | null): BoardItemRow {
  return {
    item,
    ticket: ticketIndex([item], 'ENG').tickets[0] as Ticket,
    view: ticketViewOfItem(item) as TicketView,
    displayStatus: { status: 'waiting', staleGithub: false, githubAgeMs: null },
    liveStage: null,
    actions: NO_ACTIONS,
    override: { available: false, reason: 'not-applicable' },
    decisions: NO_DECISIONS,
    viewer: null,
    autoApproving: false,
    blockedOn: null,
    stack,
    held: null,
  }
}

describe('stackOf', () => {
  const approvedUpper = itemAt(UPPER, 'merge', WAITING_MERGE, {}, BASE)

  it.each([
    { name: 'unstacked', upper: itemAt(UPPER, 'implement', RUNNING), others: [], expected: null },
    { name: 'stacked, in review, base running', upper: itemAt(UPPER, 'review', RUNNING, {}, BASE), others: [itemAt(BASE, 'review', RUNNING)], expected: { on: BASE, key: `ENG-${String(BASE)}`, mergeOrder: null } },
    { name: 'approved, base in review', upper: approvedUpper, others: [itemAt(BASE, 'review', RUNNING)], expected: { on: BASE, key: `ENG-${String(BASE)}`, mergeOrder: 'base-open' } },
    { name: 'approved, base escalated', upper: approvedUpper, others: [itemAt(BASE, 'implement', WAITING_ESCALATION)], expected: { on: BASE, key: `ENG-${String(BASE)}`, mergeOrder: 'base-needs-you' } },
    { name: 'approved, base merged', upper: approvedUpper, others: [itemAt(BASE, 'merge', WAITING_MERGE, { mergedAt: '2026-11-23T12:00:00.000Z' })], expected: { on: BASE, key: `ENG-${String(BASE)}`, mergeOrder: null } },
    { name: 'approved, base not in the index', upper: approvedUpper, others: [], expected: { on: BASE, key: `ENG-${String(BASE)}`, url: null, mergeOrder: 'base-open' } },
  ])('$name', ({ upper, others, expected }) => {
    const stack = stackFor(upper, others)
    if (expected === null) expect(stack).toBeNull()
    else expect(stack).toMatchObject(expected)
  })
})

describe('nextActionFor with a merge order', () => {
  it('still offers Open PR to an approved unstacked row', () => {
    const item = itemAt(UPPER, 'merge', WAITING_MERGE)
    expect(nextActionFor(rowOf(item, null))?.kind).toBe('open-pr')
  })

  it('offers nothing to an approved row that must wait for its base', () => {
    const item = itemAt(UPPER, 'merge', WAITING_MERGE, {}, BASE)
    const stack = stackFor(item, [])
    expect(nextActionFor(rowOf(item, stack))).toBeNull()
  })
})
