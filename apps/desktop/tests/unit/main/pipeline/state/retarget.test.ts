import { describe, expect, it } from 'vitest'
import { closeOrder, retargetsAfterClose } from '@/main/pipeline/state/retarget'
import type { ClosedPull } from '@/types/github'
import type { Ticket } from '@/utils/pipeline/ticket'
import { queuedAt, ticketAt } from '../../../../support/tickets'

const layer = (ticket: number, overrides: Partial<Ticket> = {}): Ticket => ticketAt('review', queuedAt(), { ticket, pr: { number: 100 + ticket, approvedAt: null }, ...overrides })
const pull = (number: number, baseRefName: string | null, headRefOid: string | null = 'closed-tip'): ClosedPull => ({ number, baseRefName, headRefOid })
const moves = (tickets: readonly Ticket[], closed: Ticket, closedPull: ClosedPull | undefined, closedPrs: readonly number[] = []) =>
  retargetsAfterClose(tickets, closed, closedPull, 'dev', new Set(closedPrs)).map(({ upper, base, stackedOn, dropOid }) => ({ upper: upper.ticket, base, stackedOn, dropOid }))

describe('retargetsAfterClose', () => {
  const bottom = layer(1)
  const middle = layer(2, { stackedOn: 1 })
  const top = layer(3, { stackedOn: 2 })

  it.each([
    { name: 'closed bottom: the upper moves to the integration branch', closed: bottom, pull: pull(101, 'dev'), tickets: [bottom, middle], expected: [{ upper: 2, base: 'dev', stackedOn: null, dropOid: 'closed-tip' }] },
    { name: 'closed middle: the upper moves to the bottom branch', closed: middle, pull: pull(102, '1-bottom'), tickets: [bottom, middle, top], expected: [{ upper: 3, base: '1-bottom', stackedOn: 1, dropOid: 'closed-tip' }] },
    { name: 'closed with nothing stacked on it', closed: top, pull: pull(103, '2-middle'), tickets: [bottom, middle, top], expected: [] },
    { name: 'closed bottom with no facts: falls back to the integration branch', closed: bottom, pull: undefined, tickets: [bottom, middle], expected: [{ upper: 2, base: 'dev', stackedOn: null, dropOid: null }] },
    { name: 'closed middle with no facts: never guesses a branch', closed: middle, pull: undefined, tickets: [bottom, middle, top], expected: [] },
    { name: 'closed middle with no base name: never guesses a branch', closed: middle, pull: pull(102, null), tickets: [bottom, middle, top], expected: [] },
  ])('$name', ({ closed, pull: closedPull, tickets, expected }) => {
    expect(moves(tickets, closed, closedPull)).toEqual(expected)
  })

  it('moves every ticket stacked on the closed one', () => {
    const other = layer(4, { stackedOn: 2 })
    expect(moves([bottom, middle, top, other], middle, pull(102, '1-bottom')).map((move) => move.upper)).toEqual([3, 4])
  })

  it('leaves an upper that closed in the same poll alone', () => {
    expect(moves([bottom, middle, top], middle, pull(102, '1-bottom'), [103])).toEqual([])
  })

  it('restacks an upper with no pull request yet without a base to write', () => {
    const early = ticketAt('implement', { kind: 'running', runId: null }, { ticket: 3, stackedOn: 2 })
    expect(moves([bottom, middle, early], middle, pull(102, '1-bottom'))).toEqual([{ upper: 3, base: null, stackedOn: 1, dropOid: null }])
  })

  it.each([
    { name: 'a pending drop wins', overrides: { stackDropOid: 'first-drop', stackBaseOid: 'base' }, expected: 'first-drop' },
    { name: 'the recorded base wins over the closed tip', overrides: { stackBaseOid: 'base' }, expected: 'base' },
    { name: 'the closed tip is the last resort', overrides: {}, expected: 'closed-tip' },
  ])('drops from the right oid: $name', ({ overrides, expected }) => {
    const upper = layer(3, { stackedOn: 2, ...overrides })
    expect(moves([bottom, middle, upper], middle, pull(102, '1-bottom'))[0]?.dropOid).toBe(expected)
  })
})

describe('closeOrder', () => {
  it('handles the layer highest in the stack first', () => {
    const bottom = layer(1)
    const middle = layer(2, { stackedOn: 1 })
    expect(closeOrder([bottom, middle], [bottom, middle]).map((ticket) => ticket.ticket)).toEqual([2, 1])
  })

  it('stops walking a stacking cycle', () => {
    const a = layer(1, { stackedOn: 2 })
    const b = layer(2, { stackedOn: 1 })
    expect(closeOrder([a, b], [a, b])).toHaveLength(2)
  })
})
