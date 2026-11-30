// Folds a repository's items into tickets: one per issue, its linked open pull request riding along. Pure and renderer-safe.
import type { ReconciledItem } from '@/types/state'
import type { Ticket, TicketIndex, TicketRef } from '@/types/ticket'
import { ticketKey } from '@/utils/tickets/key'

/** The pull request when it has a ticket, else the issue when it does, else whichever exists — both untracked leaves the stranded pull request as the honest Unstaged. */
function primaryOf(issue: ReconciledItem, pullRequest: ReconciledItem | null): ReconciledItem {
  if (pullRequest !== null && (pullRequest.ticket !== null || issue.ticket === null)) return pullRequest
  return issue
}

function issueRef(prefix: string, issue: ReconciledItem, pullRequest: ReconciledItem | null): TicketRef {
  return {
    kind: 'issue',
    key: ticketKey(prefix, issue.number),
    number: issue.number,
    title: issue.title,
    url: issue.url,
    pullRequest: pullRequest === null ? null : { number: pullRequest.number, url: pullRequest.url },
  }
}

function unlinkedRef(pullRequest: ReconciledItem): TicketRef {
  return { kind: 'unlinked-pr', key: `PR#${String(pullRequest.number)}`, number: pullRequest.number, title: pullRequest.title, url: pullRequest.url }
}

export function ticketIndex(items: readonly ReconciledItem[], prefix: string): TicketIndex {
  const pullRequests = new Map(items.filter((item) => item.kind === 'pull-request').map((item) => [item.number, item] as const))
  const issues = items.filter((item) => item.kind === 'issue')
  const issueNumbers = new Set(issues.map((issue) => issue.number))
  const folded = new Set<number>()
  const tickets: Ticket[] = []
  const byNumber = new Map<number, Ticket>()

  function add(ticket: Ticket): void {
    tickets.push(ticket)
    byNumber.set(ticket.ref.number, ticket)
    if (ticket.pullRequest !== null) byNumber.set(ticket.pullRequest.number, ticket)
  }

  for (const issue of issues) {
    const pullRequest = issue.linked === null ? null : (pullRequests.get(issue.linked) ?? null)
    if (pullRequest !== null) folded.add(pullRequest.number)
    add({ ref: issueRef(prefix, issue, pullRequest), issue, pullRequest, primary: primaryOf(issue, pullRequest) })
  }

  for (const pullRequest of pullRequests.values()) {
    if (folded.has(pullRequest.number)) continue
    const linkedIssue = pullRequest.linked
    const claimable = linkedIssue !== null && !issueNumbers.has(linkedIssue) && !byNumber.has(linkedIssue)
    const ref: TicketRef = claimable
      ? { kind: 'issue', key: ticketKey(prefix, linkedIssue), number: linkedIssue, title: pullRequest.title, url: pullRequest.url, pullRequest: { number: pullRequest.number, url: pullRequest.url } }
      : unlinkedRef(pullRequest)
    add({ ref, issue: null, pullRequest, primary: pullRequest })
  }

  return { tickets, byNumber }
}

/** The viewer is among the assignees of the issue or its linked pull request. */
export function ticketAssignedTo(ticket: Ticket, viewer: string): boolean {
  return (ticket.issue?.assignees.includes(viewer) ?? false) || (ticket.pullRequest?.assignees.includes(viewer) ?? false)
}

/** `<key> <title>` — `#<n> <title>` or `ENG-<n> <title>` for a ticket, `PR#<n> <title>` for a pull request with no ticket. */
export function ticketLabel(ref: TicketRef): string {
  return `${ref.key} ${ref.title}`
}

/** The issue's key or `PR#<n>` for a pull request — the label of a number with no known title. */
export function bareTicketLabel(prefix: string, number: number, kind: ReconciledItem['kind']): string {
  return kind === 'issue' ? ticketKey(prefix, number) : `PR#${String(number)}`
}

/** The label of the ticket a number resolves to; a number outside the sweep falls back to its bare key or `PR#<n>`. */
export function ticketLabelFor(index: TicketIndex, prefix: string, number: number, kind: ReconciledItem['kind']): string {
  const ticket = index.byNumber.get(number)
  return ticket !== undefined ? ticketLabel(ticket.ref) : bareTicketLabel(prefix, number, kind)
}

/** `(PR#<n>)` for a ticket with a linked pull request, `null` otherwise. */
export function prSuffixOf(ref: TicketRef): string | null {
  return ref.kind === 'issue' && ref.pullRequest !== null ? `(PR#${String(ref.pullRequest.number)})` : null
}
