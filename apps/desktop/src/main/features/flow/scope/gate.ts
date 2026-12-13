// The write gate for a scope session: it holds the proposal the operator approved and lets a write through only if that proposal names it. Pure, and opened only from the broker's approval path, never from a tool the agent calls.
import { isRef, type ScopeSummary, type TicketProposal } from '@/utils/scope/proposal'
import { withBuildSection, type BuildInput, type StepResult } from '@/utils/scope/steps'
import { mergeApproved, mockupLabelRefusal, withMockupsSection, type MockupEntry, type MockupSet, type PublishedMockup } from '@/utils/scope/mockups'

export type ScopeOp =
  | { readonly kind: 'create'; readonly ref: string }
  | { readonly kind: 'link'; readonly parent: string; readonly child: string }
  | { readonly kind: 'block'; readonly blocked: string; readonly by: string }
  | { readonly kind: 'update'; readonly key: string }

/** What an approved op carries: the proposal's own title and body, the two ticket numbers of a pair, or the approved update. */
export type Granted<O extends ScopeOp> = O extends { readonly kind: 'create' }
  ? { readonly title: string; readonly body: string }
  : O extends { readonly kind: 'update' }
    ? { readonly number: number; readonly title: string | null; readonly body: string | null }
    : { readonly first: number; readonly second: number }

export type GateCheck<O extends ScopeOp = ScopeOp> = { readonly ok: true; readonly granted: Granted<O> } | { readonly ok: false; readonly message: string }

export type GateOutcome = { readonly ok: true; readonly number: number | null } | { readonly ok: false; readonly reason: string }

export interface GateKeys {
  readonly parse: (text: string) => number | null
  readonly render: (number: number) => string
}

type Build = { readonly kind: 'approved'; readonly input: BuildInput } | { readonly kind: 'skipped'; readonly reason: string }

const NEXT: Record<StepResult['step'], string> = {
  reading: 'Ask what the reading left open, one question at a time, then call propose_build.',
  build: 'If the change has a UI, call show_mockups. Otherwise search the tracker, then call propose_tickets.',
  mockups: 'Search the tracker, then call propose_tickets. Mark each UI ticket ui: true and name its mockups.',
  tickets: 'Create the tickets now.',
}

export interface ScopeGate {
  confirmReading(): void
  settleBuild(input: BuildInput, overruled: boolean): void
  /** The missing step's refusal, or `null` when the step may be called. */
  stepRefusal(step: 'build' | 'mockups' | 'tickets'): string | null
  stepResult(step: StepResult['step']): StepResult
  approve(proposal: TicketProposal): void
  approveMockups(set: MockupSet): void
  /** Why the proposal names a mockup the operator never approved, or `null`. */
  mockupRefusal(proposal: TicketProposal): string | null
  /** What the approved proposal needs published: every approved mockup for an epic, otherwise the labels its UI tickets name; empty when nothing is needed. */
  mockupsToPublish(): readonly MockupEntry[]
  recordPublished(published: readonly PublishedMockup[]): void
  /** Stops every later write, as a failed write does. */
  halt(reason: string): void
  check<O extends ScopeOp>(op: O): GateCheck<O>
  record(op: ScopeOp, outcome: GateOutcome): void
  summary(repoId: string): ScopeSummary
}

const refuse = (message: string): GateCheck => ({ ok: false, message })

export function createScopeGate(keys: GateKeys): ScopeGate {
  let proposal: TicketProposal | null = null
  let readingConfirmed = false
  let build: Build | null = null
  let approvedMockups: readonly MockupEntry[] = []
  let published: ReadonlyMap<string, { readonly url: string; readonly darkUrl: string }> = new Map()
  let stopped: string | null = null
  let linked = 0
  const created = new Map<string, number>()
  const updated = new Set<number>()

  /** A ref resolves to the number it was created as, a key to its number; `null` when neither is known yet. */
  const numberOf = (operand: string): number | null => (isRef(operand) ? (created.get(operand) ?? null) : keys.parse(operand))

  function pairs(kind: 'link' | 'block'): readonly (readonly [string, string])[] {
    if (proposal === null) return []
    const epic = proposal.tickets.find((ticket) => ticket.epic)?.ref
    if (kind === 'link') {
      return [
        ...proposal.tickets.flatMap((ticket) => (ticket.parent === null ? [] : [[ticket.parent, ticket.ref] as const])),
        ...(epic === undefined ? [] : proposal.existing.filter((entry) => entry.action === 'adopt').map((entry) => [epic, entry.key] as const)),
      ]
    }
    return [
      ...proposal.tickets.flatMap((ticket) => ticket.blockedBy.map((by) => [ticket.ref, by] as const)),
      ...proposal.existing.flatMap((entry) => (entry.blocks ?? []).map((blocked) => [blocked, entry.key] as const)),
    ]
  }

  function checkPair(kind: 'link' | 'block', first: string, second: string): GateCheck {
    const a = numberOf(first)
    const b = numberOf(second)
    if (a === null || b === null) return refuse(`${a === null ? first : second} has not been created, and is not a ticket key.`)
    const allowed = pairs(kind).some(([x, y]) => numberOf(x) === a && numberOf(y) === b)
    return allowed ? { ok: true, granted: { first: a, second: b } } : refuse(`The approved proposal has no ${kind === 'link' ? 'parent link' : 'blocked-by pair'} for ${first} and ${second}.`)
  }

  function check(op: ScopeOp): GateCheck {
    if (proposal === null) return refuse('Nothing is approved yet. Call propose_tickets and wait for the operator.')
    if (stopped !== null) return refuse(`Writes stopped: ${stopped}. Call report_tickets.`)
    switch (op.kind) {
      case 'create': {
        const ticket = proposal.tickets.find((candidate) => candidate.ref === op.ref)
        if (ticket === undefined) return refuse(`${op.ref} is not in the approved proposal.`)
        if (created.has(op.ref)) return refuse(`${op.ref} is already created.`)
        const epic = proposal.tickets.find((candidate) => candidate.epic)
        if (epic !== undefined && !ticket.epic && !created.has(epic.ref)) return refuse(`Create the epic ${epic.ref} before its sub-tickets.`)
        const waiting = ticket.blockedBy.find((by) => isRef(by) && !created.has(by))
        if (waiting !== undefined) return refuse(`Create ${waiting} before ${op.ref}, which is blocked by it.`)
        const withBuild = build?.kind === 'approved' && (ticket.epic || proposal.shape === 'one-ticket') ? withBuildSection(ticket.body, build.input) : ticket.body
        const labels = ticket.epic ? [...published.keys()] : ticket.mockups
        const shown = labels.flatMap((name) => {
          const urls = published.get(name)
          return urls === undefined ? [] : [{ label: name, ...urls }]
        })
        return { ok: true, granted: { title: ticket.title, body: withMockupsSection(withBuild, shown) } }
      }
      case 'link':
        return checkPair('link', op.parent, op.child)
      case 'block':
        return checkPair('block', op.blocked, op.by)
      case 'update': {
        const number = keys.parse(op.key)
        const entry = number === null ? undefined : proposal.existing.find((candidate) => candidate.action === 'update' && keys.parse(candidate.key) === number)
        if (number === null || entry === undefined) return refuse(`${op.key} is not an approved update.`)
        return { ok: true, granted: { number, title: entry.title ?? null, body: entry.body ?? null } }
      }
    }
  }

  return {
    confirmReading() {
      readingConfirmed = true
    },

    settleBuild(input, overruled) {
      build = !input.major || overruled ? { kind: 'skipped', reason: input.major ? 'The operator ruled it not major.' : input.why } : { kind: 'approved', input }
    },

    stepRefusal(step) {
      if (!readingConfirmed) return 'Confirm the reading first: call confirm_reading and wait for the operator.'
      if (step !== 'build' && build === null) return 'Settle the build step first: call propose_build and wait for the operator to approve it or agree to skip it.'
      return null
    },

    stepResult(step) {
      if (step === 'build' && build?.kind === 'skipped') return { step, outcome: 'skipped', note: build.reason, next: NEXT[step] }
      const note = step === 'mockups' ? `${String(approvedMockups.length)} screens` : null
      return { step, outcome: step === 'reading' ? 'confirmed' : 'approved', note, next: NEXT[step] }
    },

    approve(next) {
      proposal = next
    },

    approveMockups(set) {
      approvedMockups = mergeApproved(approvedMockups, set)
    },

    mockupRefusal: (next) => mockupLabelRefusal(next, approvedMockups),

    mockupsToPublish() {
      if (proposal === null) return []
      if (proposal.tickets.some((ticket) => ticket.epic)) return approvedMockups
      const named = new Set(proposal.tickets.flatMap((ticket) => ticket.mockups))
      return approvedMockups.filter((entry) => named.has(entry.label))
    },

    recordPublished(urls) {
      published = new Map(urls.map((entry) => [entry.label, { url: entry.url, darkUrl: entry.darkUrl }]))
    },

    halt(reason) {
      stopped ??= reason
    },

    // The cast is the one place the op's kind is tied to the shape it is granted: `check` returns exactly `Granted<typeof op>`.
    check: check as ScopeGate['check'],

    record(op, outcome) {
      if (!outcome.ok) {
        stopped ??= outcome.reason
        return
      }
      if (op.kind === 'create' && outcome.number !== null) created.set(op.ref, outcome.number)
      else if (op.kind === 'update') {
        const number = keys.parse(op.key)
        if (number !== null) updated.add(number)
      } else if (op.kind !== 'create') linked += 1
    },

    summary(repoId) {
      const tickets = proposal?.tickets ?? []
      const order = [...tickets.filter((ticket) => ticket.epic).map((ticket) => ticket.ref), ...(proposal?.order ?? [])]
      const made = order.flatMap((ref) => {
        const number = created.get(ref)
        const ticket = tickets.find((candidate) => candidate.ref === ref)
        return number === undefined || ticket === undefined ? [] : [{ key: keys.render(number), title: ticket.title, epic: ticket.epic }]
      })
      return { repoId, created: made, updated: [...updated].map(keys.render), linked, stopped: stopped === null ? null : { reason: stopped } }
    },
  }
}
