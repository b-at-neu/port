import { describe, expect, it } from 'vitest'
import { overCap, parseScopeSummary, ticketProposal } from '@/utils/scope/proposal'
import { epicProposal, oneTicket, ticket, ticketSet } from '../../../fixtures/scope/proposal'

describe('ticketProposal', () => {
  it.each([
    ['one ticket', oneTicket()],
    ['an epic with ordered children', epicProposal()],
    ['three unrelated tickets', ticketSet({ tickets: [ticket({ ref: 'T1' }), ticket({ ref: 'T2' }), ticket({ ref: 'T3' })] })],
    ['three tickets with blockers and no epic', ticketSet()],
    ['a Size section that writes a thousand with a separator', oneTicket({ tickets: [ticket({ ref: 'T1', body: '## Size\n\nAbout 1,000 lines across 3 files.', estimate: { files: 3, lines: 1000 } })] })],
    ['an update of an existing ticket', oneTicket({ existing: [{ key: '#12', action: 'update', why: 'Same request.', title: 'New title' }] })],
    ['a ui ticket naming its mockups', oneTicket({ tickets: [ticket({ ref: 'T1', ui: true, mockups: ['A'] })] })],
    ['an existing blocker', oneTicket({ existing: [{ key: 'ENG-4', action: 'block', why: 'Needed first.', blocks: ['T1'] }] })],
  ])('accepts %s', (_name, proposal) => {
    expect(ticketProposal.safeParse(proposal).success).toBe(true)
  })

  it.each([
    ['two epics', epicProposal({ tickets: [ticket({ ref: 'T1', epic: true }), ticket({ ref: 'T2', epic: true })], order: [] })],
    ['a child without the epic as parent', epicProposal({ tickets: [ticket({ ref: 'T1', epic: true }), ticket({ ref: 'T2' })], order: ['T2'] })],
    ['a tickets proposal with one ticket', ticketSet({ tickets: [ticket({ ref: 'T1' })], order: ['T1'] })],
    ['a tickets proposal with an epic', ticketSet({ tickets: [ticket({ ref: 'T1', epic: true, estimate: null }), ticket({ ref: 'T2' })], order: ['T2'] })],
    ['a tickets proposal with a parent', ticketSet({ tickets: [ticket({ ref: 'T1' }), ticket({ ref: 'T2', parent: 'T1' })], order: ['T1', 'T2'] })],
    ['a tickets proposal whose order leaves out a ticket', ticketSet({ order: ['T1', 'T2'] })],
    ['a duplicate ref', oneTicket({ tickets: [ticket({ ref: 'T1' }), ticket({ ref: 'T1' })] })],
    ['an order that puts a blocker after its dependent', epicProposal({ order: ['T3', 'T2'] })],
    ['a blockedBy that is not transitive', epicProposal({ tickets: [ticket({ ref: 'T1', epic: true }), ticket({ ref: 'T2', parent: 'T1' }), ticket({ ref: 'T3', parent: 'T1', blockedBy: ['T2'] }), ticket({ ref: 'T4', parent: 'T1', blockedBy: ['T3'] })], order: ['T2', 'T3', 'T4'] })],
    ['a body without a Size section', oneTicket({ tickets: [ticket({ ref: 'T1', body: 'No size here.' })] })],
    ['a ticket without an estimate', oneTicket({ tickets: [ticket({ ref: 'T1', estimate: null })] })],
    ['an epic with an estimate', epicProposal({ tickets: [ticket({ ref: 'T1', epic: true }), ticket({ ref: 'T2', parent: 'T1' }), ticket({ ref: 'T3', parent: 'T1', blockedBy: ['T2'] })] })],
    ['a Size section that does not state the estimate', oneTicket({ tickets: [ticket({ ref: 'T1', estimate: { files: 12, lines: 420 } })] })],
    ['an update with neither title nor body', oneTicket({ existing: [{ key: '#12', action: 'update', why: 'Same request.' }] })],
    ['a block entry without blocks', oneTicket({ existing: [{ key: '#12', action: 'block', why: 'Needed first.' }] })],
    ['a one-ticket proposal with two tickets', oneTicket({ tickets: [ticket({ ref: 'T1' }), ticket({ ref: 'T2' })], order: ['T1', 'T2'] })],
    ['a ui ticket without mockups', oneTicket({ tickets: [ticket({ ref: 'T1', ui: true, mockups: [] })] })],
    ['mockups on a ticket that is not ui', oneTicket({ tickets: [ticket({ ref: 'T1', ui: false, mockups: ['A'] })] })],
    ['a ui epic', epicProposal({ tickets: [ticket({ ref: 'T1', epic: true, estimate: null, ui: true, mockups: ['A'] }), ticket({ ref: 'T2', parent: 'T1' }), ticket({ ref: 'T3', parent: 'T1', blockedBy: ['T2'] })] })],
    ['a repeated mockup label on one ticket', oneTicket({ tickets: [ticket({ ref: 'T1', ui: true, mockups: ['A', 'A'] })] })],
  ])('rejects %s', (_name, proposal) => {
    expect(ticketProposal.safeParse(proposal).success).toBe(false)
  })
})

describe('overCap', () => {
  it.each([
    [{ files: 40, lines: 1000 }, false],
    [{ files: 1, lines: 1001 }, true],
    [{ files: 41, lines: 10 }, true],
  ])('reads %o as over the cap: %s', (estimate, over) => {
    expect(overCap(estimate)).toBe(over)
  })
})

describe('parseScopeSummary', () => {
  const summary = { repoId: 'r1', created: [{ key: '#5', title: 'A', epic: false }], updated: [], linked: 0, stopped: null }

  it('reads a summary back', () => {
    expect(parseScopeSummary(JSON.stringify(summary))).toEqual(summary)
  })

  it.each([['text that is not JSON', 'nope'], ['JSON of another shape', '{"created":1}']])('returns null for %s', (_name, text) => {
    expect(parseScopeSummary(text)).toBeNull()
  })
})
