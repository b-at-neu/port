// The ticket proposal a scope session asks the operator to approve, and the summary it reports afterwards. Pure and shared by both processes: the flow policy, the write gate and the card all read these shapes.
import { z } from 'zod'

const REF = /^T\d+$/
const KEY = /^(?:#?\d+|[A-Za-z][A-Za-z0-9]*-\d+)$/
const SIZE_HEADING = /^## Size\b/m

const ref = z.string().regex(REF, 'a ref looks like T1')
const ticketKeyText = z.string().regex(KEY, 'a ticket key looks like #12 or ENG-12')

export const isRef = (text: string): boolean => REF.test(text)

const newTicket = z.object({
  ref,
  epic: z.boolean(),
  title: z.string().min(1).max(256),
  summary: z.string().min(1).max(600),
  body: z.string().min(1).max(65_536),
  size: z.string().min(1).max(200),
  parent: ref.nullable(),
  blockedBy: z.array(z.union([ref, ticketKeyText])).max(20),
})

const existingTicket = z.object({
  key: ticketKeyText,
  action: z.enum(['update', 'adopt', 'block']),
  why: z.string().min(1).max(300),
  title: z.string().min(1).max(256).optional(),
  body: z.string().min(1).max(65_536).optional(),
  blocks: z.array(ref).max(20).optional(),
})

const proposalObject = z.object({
  shape: z.enum(['one-ticket', 'epic']),
  why: z.string().min(1).max(200),
  tickets: z.array(newTicket).min(1).max(20),
  existing: z.array(existingTicket).max(20),
  order: z.array(ref).max(20),
})

/** The object's own fields, for the tool declaration; the cross-field rules run in the flow policy. */
export const proposalShape = proposalObject.shape

export const ticketProposal = proposalObject
  .superRefine((value, ctx) => {
    const issue = (message: string): void => {
      ctx.addIssue({ code: 'custom', message })
    }
    const refs = value.tickets.map((ticket) => ticket.ref)
    const known = new Set(refs)
    if (known.size !== refs.length) issue('Refs must be unique.')
    const epics = value.tickets.filter((ticket) => ticket.epic)
    if (value.shape === 'one-ticket') {
      if (value.tickets.length !== 1 || epics.length !== 0) issue('A one-ticket proposal has exactly one ticket, and it is not an epic.')
    } else if (epics.length !== 1) {
      issue('An epic proposal has exactly one ticket with epic: true.')
    } else {
      const epicRef = epics[0]?.ref
      for (const ticket of value.tickets) if (!ticket.epic && ticket.parent !== epicRef) issue(`${ticket.ref} must have the epic ${String(epicRef)} as its parent.`)
    }

    const mustExist = (name: string, text: string): void => {
      if (isRef(text) && !known.has(text)) issue(`${name} names ${text}, which is not a ticket in this proposal.`)
    }
    for (const ticket of value.tickets) {
      if (ticket.parent !== null) mustExist(`${ticket.ref} parent`, ticket.parent)
      for (const dependency of ticket.blockedBy) mustExist(`${ticket.ref} blockedBy`, dependency)
      if (!ticket.epic && !SIZE_HEADING.test(ticket.body)) issue(`${ticket.ref}'s body needs a "## Size" section.`)
    }
    for (const entry of value.existing) {
      for (const blocked of entry.blocks ?? []) mustExist(`${entry.key} blocks`, blocked)
      if (entry.action === 'update' && entry.title === undefined && entry.body === undefined) issue(`Updating ${entry.key} needs a title or a body.`)
      if (entry.action === 'block' && (entry.blocks ?? []).length === 0) issue(`Blocking with ${entry.key} needs a non-empty blocks list.`)
    }

    const children = value.tickets.filter((ticket) => !ticket.epic).map((ticket) => ticket.ref)
    for (const orderRef of value.order) mustExist('order', orderRef)
    const sortedOrder = [...value.order].sort()
    const sortedChildren = [...children].sort()
    if (sortedOrder.length !== sortedChildren.length || sortedOrder.some((entry, index) => entry !== sortedChildren[index])) issue('order must list every ticket that is not the epic, once each.')

    const position = new Map(value.order.map((entry, index) => [entry, index]))
    const blockedBy = new Map(value.tickets.map((ticket) => [ticket.ref, ticket.blockedBy.filter(isRef)]))
    for (const ticket of value.tickets) {
      for (const dependency of ticket.blockedBy.filter(isRef)) {
        const mine = position.get(ticket.ref)
        const theirs = position.get(dependency)
        if (mine !== undefined && (theirs === undefined || theirs >= mine)) issue(`${ticket.ref} is blocked by ${dependency}, so ${dependency} must come earlier in order.`)
      }
      const reached = new Set<string>()
      const pending = [...(blockedBy.get(ticket.ref) ?? [])]
      for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
        if (reached.has(next)) continue
        reached.add(next)
        pending.push(...(blockedBy.get(next) ?? []))
      }
      for (const dependency of reached) if (!ticket.blockedBy.includes(dependency)) issue(`${ticket.ref} must also be blocked by ${dependency}, which it depends on through another ticket.`)
    }
  })

export type TicketProposal = z.infer<typeof ticketProposal>
export type ProposedTicket = TicketProposal['tickets'][number]
export type ExistingTicketProposal = TicketProposal['existing'][number]

export const scopeSummary = z.object({
  repoId: z.string(),
  created: z.array(z.object({ key: z.string(), title: z.string(), epic: z.boolean() })),
  updated: z.array(z.string()),
  linked: z.number().int().min(0),
  stopped: z.object({ reason: z.string() }).nullable(),
})

export type ScopeSummary = z.infer<typeof scopeSummary>

export const REPORT_TICKETS_TOOL = 'mcp__port_flow__report_tickets'

export function parseScopeSummary(text: string): ScopeSummary | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  const parsed = scopeSummary.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** One line per zod issue, so a proposal the agent got wrong can be fixed and re-sent. */
export function proposalProblems(error: z.ZodError): string {
  return error.issues.map((entry) => (entry.path.length > 0 ? `${entry.path.join('.')}: ${entry.message}` : entry.message)).join('; ')
}
