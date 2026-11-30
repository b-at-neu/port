// Which ticket a pull request belongs to: pure, total, and the only place a pull request becomes a ticket number.
import { keyPattern, patternFlags, tokenPattern } from '@/utils/tickets/key'

const CLOSING_KEYWORDS = 'close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved'

function positive(raw: string | undefined): number | null {
  const number = Number(raw)
  return number > 0 ? number : null
}

/** The ticket number a `<token>-…` branch names, `null` for any other branch. */
export function branchTicket(prefix: string, headRefName: string | null): number | null {
  const match = new RegExp(`^${tokenPattern(prefix)}-`, patternFlags(prefix)).exec(headRefName ?? '')
  return positive(match?.[1])
}

/** A bare mention with no preceding closing keyword never links; only the first match in the body wins. */
export function closingReference(body: string, prefix: string): number | null {
  const pattern = new RegExp(`\\b(?:${CLOSING_KEYWORDS})\\s+${keyPattern(prefix)}\\b`, 'i')
  return positive(pattern.exec(body)?.[1])
}

/** The ticket a title starting with its key names. */
export function titleTicket(prefix: string, title: string): number | null {
  const match = new RegExp(`^${keyPattern(prefix)}\\b`, patternFlags(prefix)).exec(title)
  return positive(match?.[1])
}

/** Body closing keyword first, then branch, then title; the first hit wins and an unresolvable pull request is `null`. */
export function ticketOfPullRequest(prefix: string, pr: { readonly body: string | null; readonly headRefName: string | null; readonly title: string | null }): number | null {
  return closingReference(pr.body ?? '', prefix) ?? branchTicket(prefix, pr.headRefName) ?? titleTicket(prefix, pr.title ?? '')
}
