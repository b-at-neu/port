import { describe, expect, it } from 'vitest'
import { restacksAfter } from '@/main/pipeline/state/finish'
import { ticketOf } from '../../../../support/tickets'

const stack = (ticket: number, stackedOn: number | null) => ticketOf({ ticket, stackedOn })

describe('restacksAfter', () => {
  it.each([
    { name: 'the bottom merges with the upper stacked on it', tickets: [stack(1, null), stack(2, 1)], merged: stack(1, null), expected: [2] },
    { name: 'the middle merges while stacked on the bottom', tickets: [stack(1, null), stack(2, 1), stack(3, 2)], merged: stack(2, 1), expected: [3] },
    { name: 'an unrelated ticket is untouched', tickets: [stack(1, null), stack(4, 3), stack(5, null)], merged: stack(1, null), expected: [] },
    { name: 'two tickets stacked on the same one both move', tickets: [stack(2, 1), stack(3, 1)], merged: stack(1, null), expected: [2, 3] },
  ])('$name', ({ tickets, merged, expected }) => {
    expect(restacksAfter(tickets, merged).map((ticket) => ticket.ticket)).toEqual(expected)
  })
})
