// The scope flow's reading, build and proposal cards, and the plan stage's review card, as pending interactions on a session that would otherwise look like the documents one.
import type { HostedSessionSnapshot, PendingPermission, SessionKey } from '@/types/hosting'
import type { PendingInteraction } from '@/utils/hosting/controls'
import type { MockupEntry } from '@/utils/scope/mockups'
import type { ProposedTicket, TicketProposal } from '@/utils/scope/proposal'

export const READING_KEY = 'fixture-session-reading' as SessionKey
export const BUILD_MAJOR_KEY = 'fixture-session-build-major' as SessionKey
export const BUILD_SKIP_KEY = 'fixture-session-build-skip' as SessionKey
export const PROPOSAL_KEY = 'fixture-session-proposal' as SessionKey
export const MOCKUPS_KEY = 'fixture-session-mockups' as SessionKey
export const PLAN_REVIEW_KEY = 'fixture-session-plan-review' as SessionKey

/** A flat placeholder screen as a data URL, so the fixture needs no captured file. */
function screen(label: string, colour: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="${colour}"/><text x="240" y="155" font-size="24" text-anchor="middle" fill="#ffffff">${label}</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

function shots(label: string, refs: readonly string[], n: number, light: string, dark: string): MockupEntry {
  return {
    label,
    refs,
    light: { file: `fixture1-${String(n)}-light.png`, image: screen(label, light) },
    dark: { file: `fixture1-${String(n)}-dark.png`, image: screen(label, dark) },
  }
}

function ticket(overrides: Partial<ProposedTicket> & Pick<ProposedTicket, 'ref'>): ProposedTicket {
  return { epic: false, title: `Title ${overrides.ref}`, summary: 'Summary.', body: 'Body.\n\n## Size\n\n3 files, 100 lines.', estimate: { files: 3, lines: 100 }, parent: null, blockedBy: [], ui: false, mockups: [], ...overrides }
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

const PLAN = `## Overview

- Add an invoice CSV export to the billing screen.
- Stream rows through a writer so a busy month never sits in memory.

![Billing screen](https://github.com/acme/widgets/blob/screenshots/billing.png?raw=true)

## Changes

- \`src/billing/invoice-csv.ts\` — new: the streaming writer
- \`src/billing/export-route.ts\` — new: serves the file for a chosen month
- \`src/ui/billing.tsx\` — the Export button and month picker

## Implementation

- [ ] Write the CSV writer with one row per invoice.
- [ ] Add the export route and read invoices page by page.
- [ ] Wire the button and the month picker.
`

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
    key: MOCKUPS_KEY,
    title: 'Scope invoice export mockups',
    toolName: 'mcp__port_flow__show_mockups',
    interaction: {
      kind: 'mockups',
      input: {
        setId: 'fixture1',
        mockups: [
          shots('Export button', ['T3'], 1, '#3b82f6', '#1e3a8a'),
          shots('Month picker', ['T2', 'T3'], 2, '#10b981', '#064e3b'),
          shots('Empty month', [], 3, '#f59e0b', '#78350f'),
        ],
      },
    },
  },
  {
    key: PLAN_REVIEW_KEY,
    title: 'Plan invoice export',
    toolName: 'mcp__port__present_plan',
    interaction: { kind: 'plan-review', input: { plan: PLAN }, replanModel: 'opus' },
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
