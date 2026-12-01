// A ticket walked from claim to merge through the real transition table never leaves its phase's kanban column.
import { describe, expect, it } from 'vitest'
import { applyEvent } from '@/main/pipeline/transitions'
import type { TableContext } from '@/main/pipeline/transitions'
import type { StateEvent, TicketEvent } from '@/types/stage-labels'
import type { Stage, Ticket } from '@/utils/pipeline/ticket'
import { columnOf, ticketViewOf } from '@/utils/pipeline/stages'
import { COLUMN_KEYS } from '@/renderer/pipeline/columns'
import { REPO } from '../../../support/tickets'

const CTX: TableContext = { at: '2026-11-24T00:00:00.000Z', actor: null, repo: REPO, ref: { kind: 'issue', number: 843 } }

const handback = (stage: Stage, token: string, arg: string | null = null, pr: number | null = null): StateEvent => ({ kind: 'handback', stage, token, arg, pr, via: 'session' })
const operator = (move: Extract<TicketEvent, { kind: 'operator' }>['move']): TicketEvent => ({ kind: 'operator', move, actor: null })

const STEPS: readonly TicketEvent[] = [
  { kind: 'track', autoPlan: false },
  { kind: 'claim', stage: 'plan' },
  handback('plan', 'plan-written'),
  operator({ kind: 'approve-plan' }),
  { kind: 'claim', stage: 'implement' },
  handback('implement', 'pr-opened', '#9', 9),
  { kind: 'claim', stage: 'review' },
  handback('review', 'checks-pending'),
  operator({ kind: 'unblock', route: 'review' }),
  { kind: 'claim', stage: 'review' },
  handback('review', 'needs-revision'),
  { kind: 'claim', stage: 'revise' },
  handback('revise', 'revised'),
  { kind: 'claim', stage: 'review' },
  handback('review', 'approved'),
  { kind: 'merged' },
]

describe('a ticket walked from claim to merge', () => {
  it('visits only its phase column at each step, in stage order', () => {
    const visited: string[] = []
    let ticket: Ticket | null = null
    for (const event of STEPS) {
      const result = applyEvent(ticket, event, CTX)
      if (!result.ok) throw new Error(`${event.kind} refused: ${result.reason}`)
      ticket = result.ticket
      visited.push(columnOf(ticketViewOf(ticket)))
    }

    expect(visited).toEqual([
      ...Array<string>(3).fill('plan'),
      ...Array<string>(2).fill('implement'),
      ...Array<string>(5).fill('review'),
      ...Array<string>(2).fill('revise'),
      ...Array<string>(2).fill('review'),
      ...Array<string>(2).fill('merge'),
    ])
    expect(visited.every((column) => (COLUMN_KEYS as readonly string[]).includes(column))).toBe(true)
  })
})
