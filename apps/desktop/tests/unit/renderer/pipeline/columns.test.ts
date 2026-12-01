import { describe, expect, it } from 'vitest'
import type { RepoId } from '@/utils/repos'
import { OPERATOR_ACTIONS, OPERATOR_DECISIONS } from '@/types/actions'
import type { ActionAvailability, DecisionAvailability, OperatorAction, OperatorDecision } from '@/types/actions'
import type { BlockedOn, BoardColumnKey, BoardItemRow, LiveStage } from '@/types/board'
import type { ItemStatus } from '@/types/state'
import type { SessionKey } from '@/types/hosting'
import type { Ticket } from '@/types/ticket'
import type { Stage, Status } from '@/utils/pipeline/ticket'
import { ticketIndex } from '@/utils/tickets/ticket'
import { ticketViewOfItem } from '@/utils/pipeline/stages'
import type { TicketView } from '@/utils/pipeline/stages'
import { boardColumns, COLUMN_KEYS } from '@/renderer/pipeline/columns'
import { reconciledItem } from '../../../support/board-snapshot'
import { NOW, queuedAt, ticketAt } from '../../../support/tickets'

const NO_ACTIONS = Object.fromEntries(OPERATOR_ACTIONS.map((a): [OperatorAction, ActionAvailability] => [a, { available: false, reason: 'not-applicable' }])) as Record<OperatorAction, ActionAvailability>
const NO_DECISIONS = Object.fromEntries(OPERATOR_DECISIONS.map((d): [OperatorDecision, DecisionAvailability] => [d, { available: false, reason: 'not-applicable' }])) as Record<OperatorDecision, DecisionAvailability>

const RUNNING: Status = { kind: 'running', runId: null }
const waiting = (gate: 'plan-approval' | 'merge' | 'escalation' | 'question' | 'permission' | 'interrupted'): Status => ({ kind: 'waiting-on-you', gate, detail: '' })

interface At {
  readonly stage: Stage
  readonly status: Status
}

interface RowOverrides {
  readonly repoId?: string
  readonly number?: number
  readonly at?: At
  readonly blockedOn?: BlockedOn
  readonly autoApproving?: boolean
  readonly itemStatus?: ItemStatus
  readonly liveStage?: LiveStage
}

function row(overrides: RowOverrides): BoardItemRow {
  const repoId = (overrides.repoId ?? 'repo-a') as RepoId
  const number = overrides.number ?? 1
  const at = overrides.at ?? { stage: 'plan' as const, status: queuedAt('new') }
  const item = reconciledItem({
    repoId,
    number,
    url: 'https://example.com',
    assignees: [],
    waitingOn: null,
    ticket: ticketAt(at.stage, at.status, { ticket: number }),
  })
  return {
    item,
    ticket: ticketIndex([item], '#').tickets[0] as Ticket,
    view: ticketViewOfItem(item) as TicketView,
    displayStatus: { status: overrides.itemStatus ?? 'waiting', staleGithub: false, githubAgeMs: null },
    liveStage: overrides.liveStage ?? null,
    actions: NO_ACTIONS,
    override: { available: false, reason: 'not-applicable' },
    decisions: NO_DECISIONS,
    viewer: null,
    autoApproving: overrides.autoApproving ?? false,
    blockedOn: overrides.blockedOn ?? null,
    stack: null,
    held: null,
  }
}

const HELD: BlockedOn = { dependencies: null, session: null, comment: null }

function columnOfRow(r: BoardItemRow): BoardColumnKey | undefined {
  return boardColumns([r], { repo: 'repo-a' as RepoId }).find((column) => column.cards.length > 0)?.key
}

const CASES: readonly (readonly [string, At, BoardColumnKey])[] = [
  ['a new plan', { stage: 'plan', status: queuedAt('new') }, 'plan'],
  ['a replan', { stage: 'plan', status: queuedAt('changes-requested') }, 'plan'],
  ['a running plan', { stage: 'plan', status: RUNNING }, 'plan'],
  ['a plan awaiting approval', { stage: 'plan', status: waiting('plan-approval') }, 'plan'],
  ['a queued implement', { stage: 'implement', status: queuedAt('new') }, 'implement'],
  ['a running implement', { stage: 'implement', status: RUNNING }, 'implement'],
  ['a queued review', { stage: 'review', status: queuedAt('new') }, 'review'],
  ['a running review', { stage: 'review', status: RUNNING }, 'review'],
  ['a queued revise', { stage: 'revise', status: queuedAt('changes-requested') }, 'revise'],
  ['a running revise', { stage: 'revise', status: RUNNING }, 'revise'],
  ['a running refresh', { stage: 'refresh', status: RUNNING }, 'revise'],
  ['an escalated implement', { stage: 'implement', status: waiting('escalation') }, 'implement'],
  ['a merge awaiting the operator', { stage: 'merge', status: waiting('merge') }, 'merge'],
  ['a merged ticket', { stage: 'merge', status: { kind: 'done', at: NOW } }, 'merge'],
]

const OPERATOR_STAGES = ['implement', 'review', 'revise'] as const

const OPERATOR_NEEDED: readonly (readonly [string, Partial<RowOverrides> & { readonly status?: Status }])[] = [
  ['an escalation gate', { status: waiting('escalation') }],
  ['a question gate', { status: waiting('question') }],
  ['a permission gate', { status: waiting('permission') }],
  ['an interrupted gate', { status: waiting('interrupted') }],
  ['a held dependency', { blockedOn: HELD }],
  ['a blocked status', { status: { kind: 'blocked', on: [1], reason: 'waiting' } }],
  ['an interrupted display status', { itemStatus: 'interrupted' }],
  ['a stalled display status', { itemStatus: 'stalled' }],
  ['a live stage session', { liveStage: { agent: 'impl', sessionKey: 'session-1' as SessionKey } }],
  ['auto-approving', { autoApproving: true }],
]

describe('boardColumns', () => {
  it('returns the five phase columns in order, even for no rows', () => {
    const columns = boardColumns([], { repo: 'repo-a' as RepoId })
    expect(columns.map((c) => c.key)).toEqual(COLUMN_KEYS)
    expect(columns.map((c) => c.key)).toEqual(['plan', 'implement', 'review', 'revise', 'merge'])
    expect(columns.every((c) => c.cards.length === 0)).toBe(true)
  })

  it.each(CASES)('puts %s in %s', (_name, at, column) => {
    expect(columnOfRow(row({ at }))).toBe(column)
  })

  it.each(OPERATOR_STAGES.flatMap((stage) => OPERATOR_NEEDED.map(([name, overrides]) => [stage, name, overrides] as const)))('keeps a %s ticket with %s in its stage column', (stage, _name, { status, ...rest }) => {
    expect(columnOfRow(row({ ...rest, at: { stage, status: status ?? RUNNING } }))).toBe(stage)
  })

  it('shows every input row exactly once', () => {
    const rows = CASES.map(([, at], i) => row({ at, number: i + 1 }))
    const numbers = boardColumns(rows, { repo: 'repo-a' as RepoId }).flatMap((c) => c.cards.map((card) => card.row.item.number))
    expect([...numbers].sort((a, b) => a - b)).toEqual(rows.map((r) => r.item.number).sort((a, b) => a - b))
  })

  it('applies the repo filter to rows', () => {
    const a = row({ repoId: 'repo-a', at: { stage: 'plan', status: RUNNING }, number: 1 })
    const b = row({ repoId: 'repo-b', at: { stage: 'plan', status: RUNNING }, number: 2 })
    const columns = boardColumns([a, b], { repo: 'repo-a' as RepoId })
    expect(columns.flatMap((c) => c.cards.map((card) => card.row.item.number))).toEqual([1])
  })

  it('orders a column by pipeline stage, then by input order', () => {
    const rows = [
      row({ at: { stage: 'review', status: RUNNING }, number: 1 }),
      row({ at: { stage: 'review', status: queuedAt('new') }, number: 2 }),
      row({ at: { stage: 'review', status: RUNNING }, number: 3 }),
    ]
    const review = boardColumns(rows, { repo: 'repo-a' as RepoId }).find((c) => c.key === 'review')
    expect(review?.cards.map((card) => card.row.item.number)).toEqual([2, 1, 3])
  })

  it('gives each header a filled, non-pulsing tone in its phase palette', () => {
    const tones = boardColumns([], { repo: 'repo-a' as RepoId }).map((c) => c.tone)
    expect(tones.map((t) => t.palette)).toEqual(['plan', 'implement', 'review', 'revise', 'done'])
    expect(tones.every((t) => t.fill === 'active' && !t.pulse)).toBe(true)
  })
})
