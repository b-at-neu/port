import type { ResolvedItem } from '@/types/github'
import type { Ticket } from '@/utils/pipeline/ticket'

export type StackBase = { readonly kind: 'integration' } | { readonly kind: 'stacked'; readonly branch: string } | { readonly kind: 'missing'; readonly message: string }

/** The pull request number to read beside the candidates; `null` when the ticket is unstacked or its base has no pull request. */
export function stackBasePr(ticket: Pick<Ticket, 'stackedOn'> | null, base: Pick<Ticket, 'pr'> | null): number | null {
  if (ticket === null || ticket.stackedOn === null) return null
  return base?.pr?.number ?? null
}

interface StackBaseParams {
  readonly number: number
  readonly ticket: Pick<Ticket, 'stackedOn'> | null
  readonly base: Pick<Ticket, 'pr'> | null
  /** The base pull request as the dispatcher's re-read saw it; `undefined` when the read didn't return it. */
  readonly resolved: ResolvedItem | undefined
  readonly unavailable: boolean
  readonly integration: string
}

/** A stacked ticket never falls back to the integration branch: any doubt about its base is `missing`, which fails the launch. */
export function stackBaseOf(params: StackBaseParams): StackBase {
  const { number, ticket, base, resolved, unavailable, integration } = params
  if (ticket === null || ticket.stackedOn === null) return { kind: 'integration' }
  const stackedOn = ticket.stackedOn
  const missing = (reason: string): StackBase => ({ kind: 'missing', message: `#${String(number)} wasn't implemented: it is stacked on #${String(stackedOn)}, ${reason}. port won't start it from ${integration} instead.` })
  if (base === null) return missing("which port isn't tracking")
  if (base.pr === null) return missing('which has no pull request yet')
  if (unavailable || resolved === undefined || resolved.kind !== 'pull-request' || resolved.state !== 'OPEN' || resolved.headRefName === null) return missing(`whose pull request #${String(base.pr.number)} isn't open`)
  return { kind: 'stacked', branch: resolved.headRefName }
}
