// The ticket proposal a scope session asks the operator to approve, and the summary it reports afterwards. Pure and shared by both processes: the flow policy, the write gate and the card all read these shapes.
import { z } from 'zod'

const REF = /^T\d+$/
const KEY = /^(?:#?\d+|[A-Za-z][A-Za-z0-9]*-\d+)$/
const SIZE_HEADING = /^## Size\b/m
const ANY_HEADING = /^## /m

/** The most one ticket may be: past either number the proposal card flags it. */
export const SIZE_CAP = { lines: 1_000, files: 40 } as const

const ref = z.string().regex(REF, 'a ref looks like T1')
const ticketKeyText = z.string().regex(KEY, 'a ticket key looks like #12 or ENG-12')

export const isRef = (text: string): boolean => REF.test(text)

const estimate = z.object({ files: z.number().int().min(1).max(1_000), lines: z.number().int().min(1).max(100_000) })

export type SizeEstimate = z.infer<typeof estimate>

export const overCap = (value: SizeEstimate): boolean => value.lines > SIZE_CAP.lines || value.files > SIZE_CAP.files

/** Every integer in the text, with thousands separators read through (`1,000` is 1000). */
function integersIn(text: string): ReadonlySet<number> {
  return new Set([...text.matchAll(/\d[\d,]*/g)].map((match) => Number(match[0].replaceAll(',', ''))))
}

function sizeSection(body: string): string | null {
  const start = body.search(SIZE_HEADING)
  if (start === -1) return null
  const rest = body.slice(start + 1)
  const next = rest.search(ANY_HEADING)
  return next === -1 ? rest : rest.slice(0, next)
}

const newTicket = z.object({
  ref,
  epic: z.boolean(),
  title: z.string().min(1).max(256),
  summary: z.string().min(1).max(600),
  body: z.string().min(1).max(65_536),
  estimate: estimate.nullable(),
  parent: ref.nullable(),
  blockedBy: z.array(z.union([ref, ticketKeyText])).max(20),
  ui: z.boolean(),
  mockups: z.array(z.string().min(1).max(60)).max(12),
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
  shape: z.enum(['one-ticket', 'epic', 'tickets']),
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
    switch (value.shape) {
      case 'one-ticket':
        if (value.tickets.length !== 1 || epics.length !== 0) issue('A one-ticket proposal has exactly one ticket, and it is not an epic.')
        break
      case 'epic': {
        if (epics.length !== 1) {
          issue('An epic proposal has exactly one ticket with epic: true.')
          break
        }
        const epicRef = epics[0]?.ref
        for (const ticket of value.tickets) if (!ticket.epic && ticket.parent !== epicRef) issue(`${ticket.ref} must have the epic ${String(epicRef)} as its parent.`)
        break
      }
      case 'tickets':
        if (value.tickets.length < 2) issue('A tickets proposal has at least two tickets; use one-ticket for a single one.')
        for (const ticket of value.tickets) {
          if (ticket.epic) issue(`${ticket.ref} is an epic, but a tickets proposal has none; use the epic shape when the tickets share one goal.`)
          if (ticket.parent !== null) issue(`${ticket.ref} has a parent, but a tickets proposal has none; set parent to null.`)
        }
        break
    }

    const mustExist = (name: string, text: string): void => {
      if (isRef(text) && !known.has(text)) issue(`${name} names ${text}, which is not a ticket in this proposal.`)
    }
    for (const ticket of value.tickets) {
      if (ticket.epic && ticket.ui) issue(`${ticket.ref} is the epic and is never ui: it gets every approved mockup.`)
      if (ticket.ui && ticket.mockups.length === 0) issue(`${ticket.ref} is ui: true and needs at least one approved mockup in mockups.`)
      if (!ticket.ui && ticket.mockups.length > 0) issue(`${ticket.ref} is not ui, so its mockups must be empty.`)
      if (new Set(ticket.mockups).size !== ticket.mockups.length) issue(`${ticket.ref} lists a mockup twice.`)
      if (ticket.parent !== null) mustExist(`${ticket.ref} parent`, ticket.parent)
      for (const dependency of ticket.blockedBy) mustExist(`${ticket.ref} blockedBy`, dependency)
      if (ticket.epic) {
        if (ticket.estimate !== null) issue(`${ticket.ref} is the epic and carries no estimate.`)
        continue
      }
      const section = sizeSection(ticket.body)
      if (section === null) issue(`${ticket.ref}'s body needs a "## Size" section.`)
      if (ticket.estimate === null) {
        issue(`${ticket.ref} needs an estimate of its files and lines.`)
      } else if (section !== null) {
        const stated = integersIn(section)
        if (!stated.has(ticket.estimate.lines) || !stated.has(ticket.estimate.files)) issue(`${ticket.ref}'s "## Size" must state its estimate: ${ticket.estimate.lines.toLocaleString('en-US')} lines and ${ticket.estimate.files} files.`)
      }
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
