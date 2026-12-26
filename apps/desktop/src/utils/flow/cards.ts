// The pausing cards a flow tool can declare: each kind's input schema and the decisions the operator may give. Pure and shared, so the policy, the broker and the needs-you slot all read one registry.
import type { z } from 'zod'
import { buildInput, readingInput, type BuildInput, type ReadingInput } from '@/utils/scope/steps'
import { ticketProposal, type TicketProposal } from '@/utils/scope/proposal'
import { showMockupsInput, type MockupSet } from '@/utils/scope/mockups'
import { releaseNotesInput, type ReleaseNotesInput } from '@/utils/release/notes'
import { planReviewInput, type PlanReviewInput } from '@/utils/stage/plan-review'

export const CARD_KINDS = ['reading', 'build', 'proposal', 'mockups', 'release-notes', 'plan-review'] as const

export type CardKind = (typeof CARD_KINDS)[number]

export type FlowCard =
  | { readonly kind: 'reading'; readonly input: ReadingInput }
  | { readonly kind: 'build'; readonly input: BuildInput }
  | { readonly kind: 'proposal'; readonly input: TicketProposal }
  | { readonly kind: 'mockups'; readonly input: MockupSet }
  | { readonly kind: 'release-notes'; readonly input: ReleaseNotesInput }
  /** `replanModel` names the model the operator may switch to; absent offers no switch. */
  | { readonly kind: 'plan-review'; readonly input: PlanReviewInput; readonly replanModel?: string }

export type CardDecision =
  | { readonly kind: 'approve' }
  | { readonly kind: 'publish'; readonly notes: string }
  | { readonly kind: 'keep-editing'; readonly feedback: string }
  | { readonly kind: 'recut'; readonly shape: 'one-ticket' | 'epic' }
  | { readonly kind: 'overrule' }
  | { readonly kind: 'replan'; readonly reason?: string }

export const CARD_DECISIONS: Readonly<Record<CardKind, readonly CardDecision['kind'][]>> = {
  reading: ['approve', 'keep-editing'],
  build: ['approve', 'keep-editing', 'overrule'],
  proposal: ['approve', 'keep-editing', 'recut'],
  mockups: ['approve', 'keep-editing'],
  'release-notes': ['publish', 'keep-editing'],
  'plan-review': ['approve', 'keep-editing', 'replan'],
}

/** What the agent sends for each kind. For `mockups` it is the HTML to capture, not the card the operator sees. */
export const CARD_INPUTS: Readonly<Record<CardKind, z.ZodType>> = {
  reading: readingInput,
  build: buildInput,
  proposal: ticketProposal,
  mockups: showMockupsInput,
  'release-notes': releaseNotesInput,
  'plan-review': planReviewInput,
}

export type ParsedCard = { readonly ok: true; readonly card: FlowCard } | { readonly ok: false; readonly problems: string }

/** One line per zod issue, so an input the agent got wrong can be fixed and re-sent. */
export function inputProblems(error: z.ZodError): string {
  return error.issues.map((entry) => (entry.path.length > 0 ? `${entry.path.join('.')}: ${entry.message}` : entry.message)).join('; ')
}

/** What the agent reads back when a card tool's input fails its schema. */
export function invalidCardMessage(tool: string, problems: string): string {
  return `The ${tool} input is invalid: ${problems}. Fix it and call ${tool} again.`
}

export type ValidatedInput = { readonly ok: true; readonly input: unknown } | { readonly ok: false; readonly problems: string }

export function validateCardInput(kind: CardKind, input: unknown): ValidatedInput {
  const parsed = CARD_INPUTS[kind].safeParse(input)
  return parsed.success ? { ok: true, input: parsed.data } : { ok: false, problems: inputProblems(parsed.error) }
}

/** The card for a kind whose raw input is the card itself; `mockups` is built by capture, never parsed. */
export function parseCard(kind: CardKind, input: unknown): ParsedCard {
  const validated = validateCardInput(kind, input)
  if (!validated.ok) return validated
  switch (kind) {
    case 'reading':
      return { ok: true, card: { kind, input: validated.input as ReadingInput } }
    case 'build':
      return { ok: true, card: { kind, input: validated.input as BuildInput } }
    case 'proposal':
      return { ok: true, card: { kind, input: validated.input as TicketProposal } }
    case 'mockups':
      return { ok: false, problems: 'mockups are captured before they are shown' }
    case 'release-notes':
      return { ok: true, card: { kind, input: validated.input as ReleaseNotesInput } }
    case 'plan-review':
      return { ok: true, card: { kind, input: validated.input as PlanReviewInput } }
  }
}
