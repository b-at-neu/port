// The tools a scope session gets: tracker reads, the proposal call, the gated writes and the closing report. Every write runs only what the operator-approved proposal names; titles and bodies come from the proposal, never from the agent's arguments.
import { z } from 'zod'
import { TERMINAL_OWNS_COPY } from '@/utils/pipeline/terminal-owns'
import type { AppContext } from '@/main/app/context'
import { createScopeGate, type GateOutcome, type Granted, type ScopeOp } from '@/main/features/flow/scope/gate'
import { repoRefOf } from '@/main/pipeline/board/issue-half'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'
import { blockShape, linkShape, trackerWriteTools } from '@/main/sessions/hosting/tracker-tools'
import { readShape, searchShape, trackerReadTools, type ReadInput, type SearchInput } from '@/main/sessions/hosting/tracker-read-tools'
import type { ReadyEntry } from '@/types/actions'
import type { FlowTool, FlowToolset } from '@/types/flow'
import type { TicketWriteResult, TicketWriteTarget } from '@/types/ticket-writes'
import { parseTicketKey, ticketKey } from '@/utils/tickets/key'
import { proposalShape } from '@/utils/scope/proposal'
import { SCOPE_CARD_TOOLS, buildShape, readingShape, type StepResult } from '@/utils/scope/steps'

const text = (value: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: value }], ...(isError ? { isError: true } : {}) })

function reasonOf(result: Exclude<TicketWriteResult, { ok: true }>): string {
  switch (result.kind) {
    case 'may-exist':
      return result.message
    case 'failed':
      return `${result.classification}: ${result.message}`
    case 'invalid':
      return result.message
    case 'ownership-unreadable':
      return `could not read ${result.path}`
    case 'owned-by-terminal':
      return TERMINAL_OWNS_COPY
    case 'taken-up':
      return 'a ticket is already taken up by port'
    case 'not-found':
      return `no issue #${String(result.number)}`
  }
}

export function scopeTools(ctx: AppContext, entry: ReadyEntry): FlowToolset {
  const prefix = entry.config.ticketPrefix
  const gate = createScopeGate({ parse: (value) => parseTicketKey(prefix, value), render: (number) => ticketKey(prefix, number) })
  const repo = repoRefOf(entry)
  const target: TicketWriteTarget = { repo, repoId: entry.id, repoRoot: entry.path, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp }

  const seen: { result: TicketWriteResult | null } = { result: null }
  const lastWrite = (): TicketWriteResult | null => seen.result
  const remember = (result: TicketWriteResult): TicketWriteResult => {
    seen.result = result
    return result
  }
  const writers = trackerWriteTools({
    tracker: {
      createTicket: async (params) => remember(await ctx.tracker.createTicket(params)),
      linkParent: async (params) => remember(await ctx.tracker.linkParent(params)),
      addBlockedBy: async (params) => remember(await ctx.tracker.addBlockedBy(params)),
      updateTicket: async (params) => remember(await ctx.tracker.updateTicket(params)),
    },
    target,
    ticketPrefix: prefix,
  })
  const reads = trackerReadTools({
    tracker: ctx.tracker,
    repo,
    prefix,
    vocabulary: entry.config.displayVocabulary,
    isTracked: (number) => ctx.stores.pipelineState.ticket(entry.id, { kind: 'issue', number }) !== null,
  })

  /** Runs one gated write and tells the gate how it went, so a failure halts every later write. */
  async function gated<O extends ScopeOp>(op: O, run: (granted: Granted<O>) => Promise<ToolResult>): Promise<ToolResult> {
    const checked = gate.check(op)
    if (!checked.ok) return text(checked.message, true)
    seen.result = null
    const reply = await run(checked.granted)
    const result = lastWrite()
    const outcome: GateOutcome = result === null ? { ok: false, reason: 'the write was not sent' } : result.ok ? { ok: true, number: result.number } : { ok: false, reason: reasonOf(result) }
    gate.record(op, outcome)
    return reply
  }

  const tool = <S extends z.ZodRawShape>(name: string, description: string, shape: S, handler: (args: z.infer<z.ZodObject<S>>) => Promise<ToolResult>): FlowTool => ({
    name,
    description,
    shape,
    handler: (args) => handler(args as z.infer<z.ZodObject<S>>),
  })

  const stepText = (step: StepResult['step']): ToolResult => text(JSON.stringify(gate.stepResult(step)))

  const tools: FlowTool[] = [
    tool('search_tickets', "Searches this repository's tickets, open and closed. Each result says whether port has already taken the ticket up.", searchShape, (args) => reads.search(args as SearchInput)),
    tool('read_ticket', 'Reads one ticket in any state, with its comments, parent, children and blockers.', readShape, (args) => reads.read(args as ReadInput)),
    {
      ...tool(SCOPE_CARD_TOOLS.reading, 'Shows the operator your reading of the idea to confirm. Call it first. It returns only if the operator confirmed; otherwise you get their correction.', readingShape, () => Promise.resolve(stepText('reading'))),
      card: { kind: 'reading' },
    },
    {
      ...tool(SCOPE_CARD_TOOLS.build, 'Asks the operator to approve your build proposal, or to agree to skip it when the scope is not major. It returns only if the operator settled the step; otherwise you get their feedback.', buildShape, () => Promise.resolve(stepText('build'))),
      card: { kind: 'build', ready: () => gate.stepRefusal('build') },
    },
    {
      ...tool(SCOPE_CARD_TOOLS.tickets, 'Asks the operator to approve the tickets you plan to write. Call it before any write. It returns only if the operator approved; otherwise you get their feedback.', proposalShape, () => Promise.resolve(stepText('tickets'))),
      card: { kind: 'proposal', ready: () => gate.stepRefusal('tickets') },
    },
    tool('create_ticket', 'Creates one approved ticket by its ref (T1, T2, …) and returns its key. Create the epic first.', { ref: z.string().min(1) }, (args) =>
      gated({ kind: 'create', ref: args.ref }, (granted) => writers.create(granted)),
    ),
    tool('link_parent', 'Makes one approved ticket the child of another. Each side is a ref you already created, or a ticket key.', linkShape, (args) =>
      gated({ kind: 'link', parent: args.parent, child: args.child }, (granted) => writers.link({ parent: ticketKey(prefix, granted.first), child: ticketKey(prefix, granted.second) })),
    ),
    tool('add_blocked_by', 'Records that one approved ticket is blocked by another. Each side is a ref you already created, or a ticket key.', blockShape, (args) =>
      gated({ kind: 'block', blocked: args.blocked, by: args.by }, (granted) => writers.block({ blocked: ticketKey(prefix, granted.first), by: ticketKey(prefix, granted.second) })),
    ),
    tool('update_ticket', 'Applies the approved update to an existing ticket. Refused for a ticket port has taken up.', { key: z.string().min(1) }, (args) =>
      gated({ kind: 'update', key: args.key }, (granted) => writers.update({ key: ticketKey(prefix, granted.number), title: granted.title ?? undefined, body: granted.body ?? undefined })),
    ),
    tool('report_tickets', 'Ends the session: returns the summary of what was created, updated and linked. Always call it last, also after a stop.', {}, () => Promise.resolve(text(JSON.stringify(gate.summary(entry.id))))),
  ]

  return {
    tools,
    onApproved: ({ card, overruled }) => {
      if (card.kind === 'reading') gate.confirmReading()
      else if (card.kind === 'build') gate.settleBuild(card.input, overruled)
      else gate.approve(card.input)
    },
  }
}
