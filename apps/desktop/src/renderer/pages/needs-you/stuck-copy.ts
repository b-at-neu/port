// Lead and note copy for the two stuck Needs you kinds. Kept here so copy.ts stays under the
// 500-line limit — copy.ts delegates its stuck cases here.
import type { NeedsYouItem } from '@/types/board'
import type { StuckRepoCause } from '@/utils/pipeline/stuck'

type StuckTicket = Extract<NeedsYouItem, { readonly kind: 'stuck-ticket' }>
type StuckRepo = Extract<NeedsYouItem, { readonly kind: 'stuck-repo' }>

function countNoun(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`
}

export function stuckTicketLead(item: StuckTicket): string {
  if (item.ticket !== null) {
    const ref = `${item.ticket.kind === 'issue' ? '#' : 'PR#'}${String(item.ticket.number)}`
    const title = item.title ?? item.ticket.title
    return title !== null && title !== '' ? `${ref} ${title} has no way forward` : `${ref} has no way forward`
  }
  return item.number !== null ? `#${String(item.number)} has no way forward` : 'This item has no way forward'
}

export function stuckRepoLead(item: StuckRepo): string {
  const repo = item.repo ?? 'This repository'
  const queued = item.queued
  return `${repo} is paused, so ${countNoun(queued, 'queued ticket')} ${queued === 1 ? 'is' : 'are'} not moving`
}

export function stuckLeadCopy(item: StuckTicket | StuckRepo): string {
  if (item.kind === 'stuck-ticket') return stuckTicketLead(item)
  return stuckRepoLead(item)
}

export const STUCK_TICKET_NOTE = 'Imported from its needs you label, so port has no reason on record.'

export const STUCK_REPO_NOTE: Readonly<Record<StuckRepoCause, string>> = {
  'no-run-state': 'No run state was ever recorded for this repository.',
  paused: 'This repository is paused, so nothing is dispatching.',
  unreadable: "Its run state couldn't be read, so it counts as stopped.",
}
