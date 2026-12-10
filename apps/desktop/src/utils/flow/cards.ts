// The pausing cards a flow tool can declare: each kind's input schema and the decisions the operator may give. Pure and shared, so the policy, the broker and the needs-you slot all read one registry.
import type { z } from 'zod'
import { buildInput, readingInput, type BuildInput, type ReadingInput } from '@/utils/scope/steps'
import { ticketProposal, type TicketProposal } from '@/utils/scope/proposal'

export const CARD_KINDS = ['reading', 'build', 'proposal'] as const

export type CardKind = (typeof CARD_KINDS)[number]

export type FlowCard =
  | { readonly kind: 'reading'; readonly input: ReadingInput }
  | { readonly kind: 'build'; readonly input: BuildInput }
  | { readonly kind: 'proposal'; readonly input: TicketProposal }

export type CardDecision =
  | { readonly kind: 'approve' }
  | { readonly kind: 'keep-editing'; readonly feedback: string }
  | { readonly kind: 'recut'; readonly shape: 'one-ticket' | 'epic' }
  | { readonly kind: 'overrule' }

export const CARD_DECISIONS: Readonly<Record<CardKind, readonly CardDecision['kind'][]>> = {
  reading: ['approve', 'keep-editing'],
  build: ['approve', 'keep-editing', 'overrule'],
  proposal: ['approve', 'keep-editing', 'recut'],
}

export type ParsedCard = { readonly ok: true; readonly card: FlowCard } | { readonly ok: false; readonly problems: string }

/** One line per zod issue, so an input the agent got wrong can be fixed and re-sent. */
export function inputProblems(error: z.ZodError): string {
  return error.issues.map((entry) => (entry.path.length > 0 ? `${entry.path.join('.')}: ${entry.message}` : entry.message)).join('; ')
}

export function parseCard(kind: CardKind, input: unknown): ParsedCard {
  switch (kind) {
    case 'reading': {
      const parsed = readingInput.safeParse(input)
      return parsed.success ? { ok: true, card: { kind, input: parsed.data } } : { ok: false, problems: inputProblems(parsed.error) }
    }
    case 'build': {
      const parsed = buildInput.safeParse(input)
      return parsed.success ? { ok: true, card: { kind, input: parsed.data } } : { ok: false, problems: inputProblems(parsed.error) }
    }
    case 'proposal': {
      const parsed = ticketProposal.safeParse(input)
      return parsed.success ? { ok: true, card: { kind, input: parsed.data } } : { ok: false, problems: inputProblems(parsed.error) }
    }
  }
}
