import { describe, expect, it } from 'vitest'
import type { RepoId } from '@/utils/repos'
import { OPERATOR_ACTIONS, OPERATOR_DECISIONS } from '@/types/actions'
import type { ActionAvailability, DecisionAvailability, OperatorAction, OperatorDecision } from '@/types/actions'
import type { BlockedOn, BoardColumnKey, BoardItemRow } from '@/types/board'
import type { ItemStatus } from '@/types/state'
import type { LiveStage } from '@/types/board'
import type { SessionKey } from '@/types/hosting'
import type { Ticket } from '@/types/ticket'
import type { Stage, Status } from '@/utils/pipeline/ticket'
import { ticketIndex } from '@/utils/tickets/ticket'
import { ticketViewOfItem } from '@/utils/pipeline/stages'
import type { TicketView } from '@/utils/pipeline/stages'
import { boardPhaseGroups } from '@/renderer/pipeline/phase-groups'
import { reconciledItem } from '../../../support/board-snapshot'
import { queuedAt, ticketAt } from '../../../support/tickets'

const NO_ACTIONS = Object.fromEntries(OPERATOR_ACTIONS.map((a): [OperatorAction, ActionAvailability] => [a, { available: false, reason: 'not-applicable' }])) as Record<OperatorAction, ActionAvailability>
const NO_DECISIONS = Object.fromEntries(OPERATOR_DECISIONS.map((d): [OperatorDecision, DecisionAvailability] => [d, { available: false, reason: 'not-applicable' }])) as Record<OperatorDecision, DecisionAvailability>

const REPO = 'repo-a' as RepoId
const RUNNING: Status = { kind: 'running', runId: null }
const waiting = (gate: 'plan-approval' | 'escalation' | 'question' | 'merge'): Status => ({ kind: 'waiting-on-you', gate, detail: '' })

interface At {
  readonly stage: Stage
  readonly status: Status
}

const QUEUED: At = { stage: 'plan', status: queuedAt('new') }
const HELD: BlockedOn = { dependencies: null, session: null, comment: null }
const LIVE: LiveStage = { agent: 'plan', sessionKey: 'hosted-1' as SessionKey }

function row(overrides: {
  readonly repoId?: string
  readonly number?: number
  readonly at?: At
  readonly autoApproving?: boolean
  readonly blockedOn?: BlockedOn
  readonly displayStatus?: ItemStatus
  readonly liveStage?: LiveStage
}): BoardItemRow {
  const repoId = (overrides.repoId ?? 'repo-a') as RepoId
  const number = overrides.number ?? 1
  const at = overrides.at ?? QUEUED
  const item = reconciledItem({
    repoId,
    repo: 'o/a',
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
    displayStatus: { status: overrides.displayStatus ?? (at.status.kind === 'running' ? 'in-flight' : 'waiting'), staleGithub: false, githubAgeMs: null },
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

const at = (stage: Stage, status: Status = RUNNING): At => ({ stage, status })

describe('boardPhaseGroups', () => {
  it.each<readonly [string, readonly BoardItemRow[], readonly (readonly [BoardColumnKey, number])[]]>([
    ['one queued plan', [row({ at: QUEUED })], [['plan', 1]]],
    [
      'every phase, in reverse, in kanban order',
      [
        row({ number: 1, at: at('merge', { kind: 'done', at: '2026-01-01T00:00:00Z' }) }),
        row({ number: 2, at: at('refresh') }),
        row({ number: 3, at: at('review') }),
        row({ number: 4, at: at('implement') }),
        row({ number: 5, at: QUEUED }),
      ],
      [
        ['plan', 1],
        ['implement', 1],
        ['review', 1],
        ['revise', 1],
        ['merge', 1],
      ],
    ],
    ['two implement rows and no revise: no revise group', [row({ number: 1, at: at('implement') }), row({ number: 2, at: at('implement') })], [['implement', 2]]],
    ['refresh and revise rows share one revise group', [row({ number: 1, at: at('refresh') }), row({ number: 2, at: at('revise') })], [['revise', 2]]],
    ['no rows, no groups', [], []],
  ])('%s', (_name, rows, expected) => {
    expect(boardPhaseGroups(rows, { repo: REPO }).map((g) => [g.key, g.rows.length])).toEqual(expected)
  })

  it('orders rows in a group by stage group rank, whatever order they arrive in', () => {
    const rows = [row({ number: 1, at: at('plan', waiting('plan-approval')) }), row({ number: 2, at: at('plan') }), row({ number: 3, at: QUEUED })]
    const numbers = (input: readonly BoardItemRow[]) => boardPhaseGroups(input, { repo: REPO })[0]?.rows.map((r) => r.ticket.ref.number)
    expect(numbers([...rows].reverse())).toEqual(numbers(rows))
  })

  describe('a row that needs the operator, is held, or is joined stays under its stage', () => {
    const states: readonly (readonly [string, (stage: Stage) => BoardItemRow])[] = [
      ['escalation', (stage) => row({ at: at(stage, waiting('escalation')) })],
      ['question', (stage) => row({ at: at(stage, waiting('question')) })],
      ['blocked status', (stage) => row({ at: at(stage, { kind: 'blocked' } as Status) })],
      ['blockedOn', (stage) => row({ at: at(stage), blockedOn: HELD })],
      ['interrupted', (stage) => row({ at: at(stage), displayStatus: 'interrupted' })],
      ['stalled', (stage) => row({ at: at(stage), displayStatus: 'stalled' })],
      ['live session', (stage) => row({ at: at(stage), liveStage: LIVE })],
      ['auto-approving', (stage) => row({ at: at(stage), autoApproving: true })],
    ]
    const stages: readonly (readonly [Stage, BoardColumnKey])[] = [
      ['implement', 'implement'],
      ['review', 'review'],
      ['revise', 'revise'],
    ]

    it.each(stages.flatMap(([stage, key]) => states.map(([name, make]) => [stage, key, name, make] as const)))('%s: %s %s', (stage, key, _name, make) => {
      const groups = boardPhaseGroups([make(stage)], { repo: REPO })
      expect(groups.map((g) => g.key)).toEqual([key])
    })

    it('plan approval stays at plan and merge at merge', () => {
      expect(boardPhaseGroups([row({ at: at('plan', waiting('plan-approval')) })], { repo: REPO }).map((g) => g.key)).toEqual(['plan'])
      expect(boardPhaseGroups([row({ at: at('merge', waiting('merge')) })], { repo: REPO }).map((g) => g.key)).toEqual(['merge'])
    })
  })

  it('lists every input row exactly once, after the repository filter', () => {
    const rows = [row({ number: 1, at: QUEUED }), row({ number: 2, at: at('review') }), row({ number: 3, at: at('review') }), row({ repoId: 'repo-b', number: 4 })]
    const listed = boardPhaseGroups(rows, { repo: REPO }).flatMap((g) => g.rows.map((r) => r.ticket.ref.number))
    expect([...listed].sort()).toEqual([1, 2, 3])
  })
})
