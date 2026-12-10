// The scope flow's reading, build and proposal cards as pending interactions on a session that would otherwise look like the documents one.
import type { HostedSessionSnapshot, PendingPermission, SessionKey } from '@/types/hosting'
import type { PendingInteraction } from '@/utils/hosting/controls'
import type { ProposedTicket, TicketProposal } from '@/utils/scope/proposal'

export const READING_KEY = 'fixture-session-reading' as SessionKey
export const BUILD_MAJOR_KEY = 'fixture-session-build-major' as SessionKey
export const BUILD_SKIP_KEY = 'fixture-session-build-skip' as SessionKey
export const PROPOSAL_KEY = 'fixture-session-proposal' as SessionKey

function ticket(overrides: Partial<ProposedTicket> & Pick<ProposedTicket, 'ref'>): ProposedTicket {
  return { epic: false, title: `Title ${overrides.ref}`, summary: 'Summary.', body: 'Body.\n\n## Size\n\n3 files, 100 lines.', estimate: { files: 3, lines: 100 }, parent: null, blockedBy: [], ...overrides }
}

const PROPOSAL: TicketProposal = {
  shape: 'epic',
  why: 'Too large for one pull request.',
  tickets: [
    ticket({ ref: 'T1', epic: true, title: 'Invoice export', body: 'Epic body.', estimate: null }),
    ticket({ ref: 'T2', parent: 'T1', title: 'CSV writer', estimate: { files: 6, lines: 240 } }),
    ticket({ ref: 'T3', parent: 'T1', blockedBy: ['T2'], title: 'Export route and screen', body: 'Body.\n\n## Size\n\n44 files, 1,320 lines.', estimate: { files: 44, lines: 1320 } }),
  ],
  existing: [],
  order: ['T2', 'T3'],
}

const CARDS: readonly { readonly key: SessionKey; readonly title: string; readonly toolName: string; readonly interaction: PendingInteraction }[] = [
  {
    key: READING_KEY,
    title: 'Scope invoice export',
    toolName: 'mcp__port_flow__confirm_reading',
    interaction: {
      kind: 'reading',
      input: {
        idea: 'Let finance download all invoices for a month as one CSV file.',
        purpose: 'Finance reconciles invoices by hand today, one at a time.',
        affected: 'Finance users on the billing screen.',
        touches: ['src/billing/invoices.ts', 'src/ui/billing.tsx'],
        ambiguities: ['Whether voided invoices belong in the file.'],
      },
    },
  },
  {
    key: BUILD_MAJOR_KEY,
    title: 'Scope invoice export build',
    toolName: 'mcp__port_flow__propose_build',
    interaction: {
      kind: 'build',
      input: {
        major: true,
        why: 'The export adds a streaming writer and a new download route.',
        components: [
          { name: 'InvoiceCsvWriter', role: 'Streams invoice rows as CSV.' },
          { name: 'export route', role: 'Serves the file for a chosen month.' },
        ],
        dataFlow: 'The billing screen asks the route for a month. The route reads invoices page by page and pipes them through the writer.',
        tradeOffs: [{ choice: 'Stream instead of buffering', because: 'A busy month holds tens of thousands of rows.' }],
      },
    },
  },
  {
    key: BUILD_SKIP_KEY,
    title: 'Scope invoice label build',
    toolName: 'mcp__port_flow__propose_build',
    interaction: { kind: 'build', input: { major: false, why: 'A copy change in one existing component.' } },
  },
  {
    key: PROPOSAL_KEY,
    title: 'Scope invoice export tickets',
    toolName: 'mcp__port_flow__propose_tickets',
    interaction: {
      kind: 'proposal',
      input: PROPOSAL,
    },
  },
]

/** One session per card, cloned from `documents` so everything but the pending interaction matches it. */
export function scopeCardSnapshots(documents: HostedSessionSnapshot): readonly HostedSessionSnapshot[] {
  const [permission] = documents.pendingPermissions
  if (permission === undefined) return []
  return CARDS.map((card): HostedSessionSnapshot => {
    const pending: PendingPermission = { ...permission, permissionId: `${card.key}-permission`, toolName: card.toolName, interaction: card.interaction }
    return { ...documents, sessionKey: card.key, claudeSessionId: `${card.key}-claude`, title: card.title, pendingPermissions: [pending] }
  })
}
