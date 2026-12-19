// The ticket a config pull request closes: the one an earlier failed attempt left behind, or a new one. Reuse is read from the local audit log, so a failed pull request followed by a re-run files exactly one ticket.
import type { AppContext } from '@/main/app/context'
import { readAuditLog } from '@/main/github/writes/audit'
import type { LinearSetupSubject } from '@/types/linear'
import type { TicketWriteTarget } from '@/types/ticket-writes'
import type { AuditEntry } from '@/types/writes'
import { ticketKey } from '@/utils/tickets/key'
import { whyNot } from '@/utils/tickets/why-not'

interface TicketedEntry {
  readonly ticket: number | null
  readonly result: 'applied' | 'failed'
}

export interface ConfigTicketParams<Entry extends AuditEntry & TicketedEntry> {
  readonly target: TicketWriteTarget
  readonly prefix: string
  readonly title: string
  readonly body: string
  readonly linear?: LinearSetupSubject
  /** Narrows the audit log to this flow's entries. */
  readonly previous: (entry: AuditEntry) => entry is Entry
  /** Picks the earlier attempts at this same change. */
  readonly match: (entry: Entry) => boolean
}

export type ConfigTicketResult = { readonly ok: true; readonly number: number; readonly key: string; readonly reused: boolean } | { readonly ok: false; readonly message: string }

export async function configTicket<Entry extends AuditEntry & TicketedEntry>(ctx: Pick<AppContext, 'tracker' | 'paths'>, params: ConfigTicketParams<Entry>): Promise<ConfigTicketResult> {
  const { target, prefix } = params
  const log = await readAuditLog(ctx.paths.userData, { repo: `${target.repo.owner}/${target.repo.name}` })
  if (!log.ok) return { ok: false, message: `Couldn't read port's write log to check for a ticket from an earlier attempt: ${log.message}` }

  const newest = log.entries
    .filter((entry): entry is Entry => params.previous(entry) && params.match(entry) && typeof entry.ticket === 'number')
    .at(-1)
  if (newest?.result === 'failed' && newest.ticket !== null) return { ok: true, number: newest.ticket, key: ticketKey(prefix, newest.ticket), reused: true }

  const created = await ctx.tracker.createTicket({ target, title: params.title, body: params.body, assignSelf: true, ...(params.linear === undefined ? {} : { linear: params.linear }) })
  if (!created.ok) return { ok: false, message: `Couldn't file the ticket: ${whyNot(created)}` }
  return { ok: true, number: created.number, key: ticketKey(prefix, created.number), reused: false }
}
