// searchTickets: open and closed issues of one repository matching a phrase, in one GraphQL search.
import type { GitHubReadContext } from '@/main/github/context'
import { bodyOf, classifyFailure, parseEnvelope } from '@/main/github/envelope'
import { fieldListOf } from '@/main/github/map'
import { graphqlRequest } from '@/main/github/request'
import type { TicketSearchHit, TicketSearchParams, TicketSearchResponse, TicketSearchState } from '@/types/ticket-read'

const LABEL_PAGE_SIZE = 20

function searchDocument(first: number): string {
  return `query($q: String!) {
  search(query: $q, type: ISSUE, first: ${String(first)}) {
    issueCount
    nodes { ... on Issue { number title url state labels(first: ${LABEL_PAGE_SIZE}) { nodes { name } } } }
  }
}`
}

const STATE_QUALIFIER: Readonly<Record<TicketSearchState, string>> = { open: 'is:open ', closed: 'is:closed ', all: '' }

function hitOf(node: unknown): TicketSearchHit | undefined {
  if (typeof node !== 'object' || node === null) return undefined
  const raw = node as Record<string, unknown>
  if (typeof raw.number !== 'number') return undefined
  return {
    number: raw.number,
    title: typeof raw.title === 'string' ? raw.title : '',
    url: typeof raw.url === 'string' ? raw.url : '',
    state: raw.state === 'OPEN' ? 'OPEN' : 'CLOSED',
    labels: fieldListOf(raw.labels, 'name'),
  }
}

function quotedPhrase(phrase: string): string {
  return `"${phrase.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/** The phrase is sent as one quoted literal, so a qualifier typed inside it is text and cannot add a second scope. */
export async function searchTickets(ctx: GitHubReadContext, params: TicketSearchParams): Promise<TicketSearchResponse> {
  const fetchedAt = ctx.clock.now().toISOString()
  const q = `repo:${params.repo.owner}/${params.repo.name} is:issue ${STATE_QUALIFIER[params.state]}${quotedPhrase(params.query)}`
  const result = await ctx.githubHttp({ ...graphqlRequest(searchDocument(params.first), { q }), repo: params.repo })

  const text = bodyOf(result)
  const parsed = text !== undefined ? parseEnvelope(text) : undefined
  const verdict = classifyFailure(result, parsed)
  if (verdict.kind !== 'ok') return { ok: false, kind: verdict.kind, message: verdict.message, fetchedAt }
  if (parsed === undefined || !parsed.ok) return { ok: false, kind: 'no-data', message: 'internal: an ok verdict without a parsed envelope', fetchedAt }

  const { value } = parsed
  const searchError = value.errors?.[0]
  if (searchError !== undefined) return { ok: false, kind: 'no-data', message: `GitHub reported an error searching: ${searchError.message ?? 'no detail'}`, fetchedAt }

  const search = value.data?.search as { issueCount?: unknown; nodes?: unknown } | null | undefined
  if (search === undefined || search === null || typeof search.issueCount !== 'number' || !Array.isArray(search.nodes)) {
    return { ok: false, kind: 'no-data', message: 'GitHub returned no search results envelope', fetchedAt }
  }
  const hits = search.nodes.map(hitOf).filter((hit): hit is TicketSearchHit => hit !== undefined)
  return { ok: true, hits, total: search.issueCount, fetchedAt }
}
