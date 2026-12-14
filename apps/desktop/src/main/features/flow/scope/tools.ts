// The tools a scope session gets: tracker reads, the proposal call, the gated writes and the closing report. Every write runs only what the operator-approved proposal names; titles and bodies come from the proposal, never from the agent's arguments.
import { z } from 'zod'
import { TERMINAL_OWNS_COPY } from '@/utils/pipeline/terminal-owns'
import type { AppContext } from '@/main/app/context'
import { createScopeGate, type GateOutcome, type Granted, type ScopeOp } from '@/main/features/flow/scope/gate'
import { repoRefOf } from '@/main/pipeline/board/issue-half'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'
import { blockShape, linkShape, trackerWriteTools } from '@/main/sessions/hosting/tracker-tools'
import { readShape, searchShape, trackerReadTools, type ReadInput, type SearchInput } from '@/main/sessions/hosting/tracker-read-tools'
import type { FlowRun } from '@/main/features/flow/definitions'
import type { FlowTool, FlowToolset, PreparedCard } from '@/types/flow'
import type { TicketWriteResult, TicketWriteTarget } from '@/types/ticket-writes'
import { parseTicketKey, ticketKey } from '@/utils/tickets/key'
import { proposalShape, type TicketProposal } from '@/utils/scope/proposal'
import { showMockupsShape, type MockupEntry, type MockupShot, type ShowMockupsInput } from '@/utils/scope/mockups'
import { SCOPE_CARD_TOOLS, buildShape, readingShape, type StepResult } from '@/utils/scope/steps'
import { publishMockups } from '@/main/features/flow/scope/publish'
import { pathOps } from '@/main/platform/paths'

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

export async function scopeTools(ctx: AppContext, run: FlowRun): Promise<FlowToolset> {
  const { entry } = run
  const prefix = entry.config.ticketPrefix
  const stored = run.resumeId === undefined ? null : await ctx.stores.scopeSnapshots.find(run.resumeId)
  const gate = createScopeGate({ parse: (value) => parseTicketKey(prefix, value), render: (number) => ticketKey(prefix, number) }, stored?.gate ?? null)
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

  const runKey = stored?.runKey ?? `scope-${globalThis.crypto.randomUUID().slice(0, 8)}`
  const mockupDir = pathOps.join(ctx.paths.temp, 'port-mockups', runKey)
  let publishing: Promise<void> | null = null
  let sessionId: string | null = run.resumeId ?? null

  /** Saved after every gate transition and write result, so a restart resumes where this one stopped. */
  const save = (): void => {
    if (sessionId !== null) ctx.stores.scopeSnapshots.save(sessionId, { runKey, gate: gate.snapshot() })
  }

  /** Every gated write waits for the publish, and a failure stops them like a failed write. Does nothing once published, or when no mockup is needed. */
  function publish(): void {
    if (!gate.needsPublish()) return
    publishing = publishMockups(ctx, { cwd: entry.path, dir: mockupDir, key: runKey, entries: gate.mockupsToPublish() }).then((result) => {
      if (result.ok) gate.recordPublished(result.urls)
      else gate.halt(`Publishing the mockups failed: ${result.reason}`)
      save()
    })
  }

  publish()

  async function captureTheme(mockup: ShowMockupsInput['mockups'][number], theme: 'light' | 'dark', file: string, signal: AbortSignal): Promise<{ ok: true; shot: MockupShot } | { ok: false; message: string }> {
    const request = { html: mockup.html, theme, width: mockup.width ?? 1_200, height: mockup.height ?? 800, scrolls: mockup.scrolls ?? false, file: pathOps.join(mockupDir, file) }
    const result = await ctx.capture.mockup(request, signal)
    if (!result.ok) return { ok: false, message: `Capture failed for "${mockup.label}" (${theme}): ${result.message}. Fix the fragment and call show_mockups again.` }
    return { ok: true, shot: { file, image: result.dataUrl } }
  }

  async function captureMockups(input: unknown, signal: AbortSignal): Promise<PreparedCard> {
    const setId = globalThis.crypto.randomUUID().slice(0, 8)
    const captured: MockupEntry[] = []
    for (const [index, mockup] of (input as ShowMockupsInput).mockups.entries()) {
      const name = `${setId}-${String(index + 1)}`
      const light = await captureTheme(mockup, 'light', `${name}-light.png`, signal)
      if (!light.ok) return light
      const dark = await captureTheme(mockup, 'dark', `${name}-dark.png`, signal)
      if (!dark.ok) return dark
      if (light.shot.image === dark.shot.image) {
        return { ok: false, message: `The dark capture of "${mockup.label}" is identical to the light one. Use the theme tokens (var(--background) and the like) instead of fixed colours, and call show_mockups again.` }
      }
      captured.push({ label: mockup.label, refs: mockup.refs, light: light.shot, dark: dark.shot })
    }
    return { ok: true, card: { kind: 'mockups', input: { setId, mockups: captured } } }
  }

  /** Runs one gated write and tells the gate how it went, so a failure halts every later write. */
  async function gated<O extends ScopeOp>(op: O, run: (granted: Granted<O>) => Promise<ToolResult>): Promise<ToolResult> {
    if (publishing !== null) await publishing
    const checked = gate.check(op)
    if (!checked.ok) return text(checked.message, true)
    seen.result = null
    const reply = await run(checked.granted)
    const result = lastWrite()
    const outcome: GateOutcome = result === null ? { ok: false, reason: 'the write was not sent' } : result.ok ? { ok: true, number: result.number } : { ok: false, reason: reasonOf(result) }
    gate.record(op, outcome)
    save()
    return reply
  }

  const tool = <S extends z.ZodRawShape>(name: string, description: string, shape: S, handler: (args: z.infer<z.ZodObject<S>>) => Promise<ToolResult>): FlowTool => ({
    name,
    description,
    shape,
    handler: (args) => handler(args as z.infer<z.ZodObject<S>>),
  })

  const stepText = (step: StepResult['step']): ToolResult => text(JSON.stringify(gate.stepResult(step)))

  let filed = false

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
      ...tool(SCOPE_CARD_TOOLS.mockups, 'Draws mockups of the UI change as static HTML fragments, captures them and shows them to the operator. Call it only for a UI change. A new call replaces the pending set. It returns only if the operator approved; otherwise you get their feedback.', showMockupsShape, () => Promise.resolve(stepText('mockups'))),
      card: { kind: 'mockups', ready: () => gate.stepRefusal('mockups'), prepare: captureMockups },
    },
    {
      ...tool(SCOPE_CARD_TOOLS.tickets, 'Asks the operator to approve the tickets you plan to write. Call it before any write. It returns only if the operator approved; otherwise you get their feedback.', proposalShape, () => Promise.resolve(stepText('tickets'))),
      card: { kind: 'proposal', ready: (input) => gate.stepRefusal('tickets') ?? gate.mockupRefusal(input as TicketProposal) },
    },
    tool('create_ticket', 'Creates one approved ticket by its ref (T1, T2, …) and returns its key. Create the epic first, if there is one.', { ref: z.string().min(1) }, (args) =>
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
    tool('report_tickets', 'Returns the summary of what was created, updated and linked. Always call it last, also after a stop. Once a ticket was created, the session ends after your reply.', {}, () => {
      const summary = gate.summary(entry.id)
      filed = summary.created.length > 0
      if (filed && sessionId !== null) ctx.stores.scopeSnapshots.drop(sessionId)
      return Promise.resolve(text(JSON.stringify(summary)))
    }),
  ]

  return {
    tools,
    finished: () => filed,
    onApproved: ({ card, overruled }) => {
      if (card.kind === 'reading') gate.confirmReading()
      else if (card.kind === 'build') gate.settleBuild(card.input, overruled)
      else if (card.kind === 'mockups') gate.approveMockups(card.input)
      else if (card.kind === 'proposal') {
        gate.approve(card.input)
        publish()
      }
      save()
    },
    onSessionId: (id) => {
      if (id === sessionId) return
      const previous = sessionId
      sessionId = id
      save()
      if (previous !== null) ctx.stores.scopeSnapshots.drop(previous)
    },
  }
}
