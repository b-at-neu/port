import type { ProposedTicket, TicketProposal } from '@/utils/scope/proposal'

export function ticket(overrides: Partial<ProposedTicket> & Pick<ProposedTicket, 'ref'>): ProposedTicket {
  return { epic: false, title: `Title ${overrides.ref}`, summary: 'Summary.', body: 'Body.\n\n## Size\n\n3 files, 100 lines.', estimate: { files: 3, lines: 100 }, parent: null, blockedBy: [], ui: false, mockups: [], ...overrides }
}

export function oneTicket(overrides: Partial<TicketProposal> = {}): TicketProposal {
  return { shape: 'one-ticket', why: 'Small enough for one pull request.', tickets: [ticket({ ref: 'T1' })], existing: [], order: ['T1'], ...overrides }
}

/** Three peer tickets, no epic: T3 is blocked by T1 and T2, and T2 by T1. */
export function ticketSet(overrides: Partial<TicketProposal> = {}): TicketProposal {
  return {
    shape: 'tickets',
    why: 'Three pieces that only block one another.',
    tickets: [ticket({ ref: 'T1' }), ticket({ ref: 'T2', blockedBy: ['T1'] }), ticket({ ref: 'T3', blockedBy: ['T1', 'T2'] })],
    existing: [],
    order: ['T1', 'T2', 'T3'],
    ...overrides,
  }
}

/** An epic T1 with children T2 and T3, where T3 is blocked by T2. */
export function epicProposal(overrides: Partial<TicketProposal> = {}): TicketProposal {
  return {
    shape: 'epic',
    why: 'Too large for one pull request.',
    tickets: [ticket({ ref: 'T1', epic: true, body: 'Epic body.', estimate: null }), ticket({ ref: 'T2', parent: 'T1' }), ticket({ ref: 'T3', parent: 'T1', blockedBy: ['T2'] })],
    existing: [],
    order: ['T2', 'T3'],
    ...overrides,
  }
}
