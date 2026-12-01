import { describe, expect, it } from 'vitest'
import { stackabilitiesOf } from '@/utils/pipeline/stackability'
import type { NotStackableReason, StackOccupant, StackTicket } from '@/utils/pipeline/stackability'

const EPIC = 1
const ticket = (item: number, openBlockers: StackTicket['openBlockers'], epic: StackTicket['epic'] = EPIC): StackTicket => ({ item, epic, openBlockers })
const occupant = (item: number, overrides: Partial<StackOccupant> = {}): StackOccupant => ({ item, stackedOn: null, openPullRequest: true, ...overrides })

function run(candidates: readonly StackTicket[], others: readonly StackTicket[] = [], occupants: readonly StackOccupant[] = [occupant(10)]) {
  const known = new Map([...others, ...candidates].map((t) => [t.item, t]))
  return stackabilitiesOf(candidates, known, occupants)
}

const stacked = (on: number) => ({ kind: 'stack', on })
const not = (reason: NotStackableReason) => ({ kind: 'not-stackable', reason })

describe('stackabilitiesOf', () => {
  const rows: readonly { readonly name: string; readonly candidate: StackTicket; readonly others?: readonly StackTicket[]; readonly occupants?: readonly StackOccupant[]; readonly expected: unknown }[] = [
    { name: 'no blockers', candidate: ticket(20, []), expected: not('no-blockers') },
    { name: 'no epic', candidate: ticket(20, [10], null), others: [ticket(10, [])], expected: not('no-epic') },
    { name: 'unread blockers', candidate: ticket(20, 'unread'), expected: not('unread') },
    { name: 'unread epic', candidate: ticket(20, [10], 'unread'), others: [ticket(10, [])], expected: not('unread') },
    { name: 'a blocker in another epic', candidate: ticket(20, [10]), others: [ticket(10, [], 2)], expected: not('other-epic') },
    { name: 'a blocker with no epic', candidate: ticket(20, [10]), others: [ticket(10, [], null)], expected: not('other-epic') },
    { name: 'a blocker missing from known', candidate: ticket(20, [10]), expected: not('unread') },
    { name: 'a blocker with an unread epic', candidate: ticket(20, [10]), others: [ticket(10, [], 'unread')], expected: not('unread') },
    { name: 'a single blocker', candidate: ticket(20, [10]), others: [ticket(10, [])], expected: stacked(10) },
    { name: 'a duplicated blocker', candidate: ticket(20, [10, 10]), others: [ticket(10, [])], expected: stacked(10) },
    { name: 'a linear chain of three stacks on the top', candidate: ticket(20, [10, 11, 12]), others: [ticket(12, []), ticket(11, [12]), ticket(10, [11])], expected: stacked(10) },
    { name: 'parallel blockers', candidate: ticket(20, [10, 11]), others: [ticket(10, []), ticket(11, [])], expected: not('not-a-chain') },
    { name: 'a top that reaches two parallel blockers', candidate: ticket(20, [10, 11, 12]), others: [ticket(10, [11, 12]), ticket(11, []), ticket(12, [])], expected: not('not-a-chain') },
    { name: 'a cycle', candidate: ticket(20, [10, 11]), others: [ticket(10, [11]), ticket(11, [10])], expected: not('not-a-chain') },
    { name: 'a blocker with unread links', candidate: ticket(20, [10, 11]), others: [ticket(10, [11]), ticket(11, 'unread')], expected: not('unread') },
    { name: 'a base with an open pull request while escalated', candidate: ticket(20, [10]), others: [ticket(10, [])], occupants: [occupant(10)], expected: stacked(10) },
    { name: 'a base with no open pull request', candidate: ticket(20, [10]), others: [ticket(10, [])], occupants: [occupant(10, { openPullRequest: false })], expected: not('base-no-pull-request') },
    { name: 'a base that is not occupied', candidate: ticket(20, [10]), others: [ticket(10, [])], occupants: [], expected: not('base-no-pull-request') },
    { name: 'a base already stacked on by an occupant', candidate: ticket(20, [10]), others: [ticket(10, [])], occupants: [occupant(10), occupant(15, { stackedOn: 10 })], expected: not('base-taken') },
    { name: 'the candidate itself already stacked on the base', candidate: ticket(20, [10]), others: [ticket(10, [])], occupants: [occupant(10), occupant(20, { stackedOn: 10 })], expected: stacked(10) },
  ]

  for (const row of rows) {
    it(row.name, () => {
      expect(run([row.candidate], row.others, row.occupants).get(row.candidate.item)).toEqual(row.expected)
    })
  }

  it('the lowest number takes a base two candidates share', () => {
    const result = run([ticket(22, [10]), ticket(21, [10])], [ticket(10, [])])
    expect(result.get(21)).toEqual(stacked(10))
    expect(result.get(22)).toEqual(not('base-taken'))
  })

  it('two independent chains in one epic each stack on their own base', () => {
    const occupants = [occupant(10), occupant(30)]
    const result = run([ticket(20, [10]), ticket(40, [30])], [ticket(10, []), ticket(30, [])], occupants)
    expect(result.get(20)).toEqual(stacked(10))
    expect(result.get(40)).toEqual(stacked(30))
  })
})
