// What the label migration needs from GitHub: each old and new label's name and colour, and the open issues and pull requests carrying each old one. One call, and it fails as a whole.
import type { GitHubReadContext } from '@/main/github/context'
import { bodyOf, classifyFailure, parseEnvelope } from '@/main/github/envelope'
import { repoGraphqlRequest } from '@/main/github/request'
import type { GitHubRepoRef } from '@/types/github'
import type { LabelFact, LabelFacts, LegacyKey, MigrationItem, OldLabelFact } from '@/types/label-migration'
import type { DisplayKey } from '@/utils/labels/display'

const ITEM_PAGE = 100

export interface LabelFactsRequest {
  readonly old: readonly { readonly key: LegacyKey; readonly name: string }[]
  readonly current: readonly { readonly key: DisplayKey; readonly name: string }[]
}

export type LabelFactsRead = { readonly ok: true; readonly facts: LabelFacts } | { readonly ok: false; readonly message: string }

const ITEMS = `totalCount nodes { number labels(first: 50) { nodes { name } } }`

function documentFor(request: LabelFactsRequest): string {
  const variables = [...request.old.map((_, index) => `$o${String(index)}: String!`), ...request.current.map((_, index) => `$n${String(index)}: String!`)].join(', ')
  const old = request.old.map((_, index) => `o${String(index)}: label(name: $o${String(index)}) { name color issues(states: OPEN, first: ${String(ITEM_PAGE)}) { ${ITEMS} } pullRequests(states: OPEN, first: ${String(ITEM_PAGE)}) { ${ITEMS} } }`)
  const current = request.current.map((_, index) => `n${String(index)}: label(name: $n${String(index)}) { name color }`)
  return `query LabelMigrationFacts($owner: String!, $name: String!, ${variables}) { repository(owner: $owner, name: $name) { ${[...old, ...current].join(' ')} } }`
}

function objectOf(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Readonly<Record<string, unknown>>) : null
}

function itemsOf(connection: unknown, kind: MigrationItem['kind']): { readonly items: readonly MigrationItem[]; readonly total: number; readonly truncated: boolean } | null {
  const source = objectOf(connection)
  const nodes = source?.nodes
  if (typeof source?.totalCount !== 'number' || !Array.isArray(nodes)) return null
  const items: MigrationItem[] = []
  for (const node of nodes as unknown[]) {
    const item = objectOf(node)
    const labels = objectOf(item?.labels)?.nodes
    if (typeof item?.number !== 'number' || !Array.isArray(labels)) return null
    items.push({ kind, number: item.number, labels: (labels as unknown[]).flatMap((label) => (typeof objectOf(label)?.name === 'string' ? [String(objectOf(label)?.name)] : [])) })
  }
  return { items, total: source.totalCount, truncated: source.totalCount > nodes.length }
}

type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false }

function factOf(value: unknown): Parsed<LabelFact> {
  if (value === null) return { ok: true, value: null }
  const label = objectOf(value)
  return typeof label?.name === 'string' && typeof label.color === 'string' ? { ok: true, value: { name: label.name, color: label.color } } : { ok: false }
}

function oldFactOf(value: unknown): Parsed<OldLabelFact> {
  const base = factOf(value)
  if (!base.ok || base.value === null) return base as Parsed<OldLabelFact>
  const source = objectOf(value)
  const issues = itemsOf(source?.issues, 'issue')
  const pullRequests = itemsOf(source?.pullRequests, 'pull-request')
  if (issues === null || pullRequests === null) return { ok: false }
  return { ok: true, value: { ...base.value, items: [...issues.items, ...pullRequests.items], total: issues.total + pullRequests.total, truncated: issues.truncated || pullRequests.truncated } }
}

/** Any error, missing alias or unreadable node fails the whole read: a hidden alias could make a label look itemless, and then it would be deleted. */
export function parseLabelFacts(body: string, request: LabelFactsRequest): LabelFactsRead {
  const envelope = parseEnvelope(body)
  if (!envelope.ok) return { ok: false, message: "GitHub's reply wasn't JSON" }
  const { data, errors = [] } = envelope.value
  if (errors.length > 0) return { ok: false, message: errors[0]?.message ?? 'GitHub reported an error' }
  const repository = objectOf(data?.repository)
  if (repository === null) return { ok: false, message: 'the response carried no repository' }

  const old: Partial<Record<LegacyKey, OldLabelFact>> = {}
  const current: Partial<Record<DisplayKey, LabelFact>> = {}
  for (const [index, { key }] of request.old.entries()) {
    const alias = `o${String(index)}`
    const parsed = alias in repository ? oldFactOf(repository[alias]) : { ok: false as const }
    if (!parsed.ok) return { ok: false, message: `the lookup for an old label (${alias}) was missing or unreadable` }
    old[key] = parsed.value
  }
  for (const [index, { key }] of request.current.entries()) {
    const alias = `n${String(index)}`
    const parsed = alias in repository ? factOf(repository[alias]) : { ok: false as const }
    if (!parsed.ok) return { ok: false, message: `the lookup for a current label (${alias}) was missing or unreadable` }
    current[key] = parsed.value
  }
  return { ok: true, facts: { old: old as LabelFacts['old'], current: current as LabelFacts['current'] } }
}

export async function readLabelFacts(ctx: GitHubReadContext, params: { readonly repo: GitHubRepoRef; readonly request: LabelFactsRequest }): Promise<LabelFactsRead> {
  const { request } = params
  const entries: [string, string][] = [...request.old.map((label, index): [string, string] => [`o${String(index)}`, label.name]), ...request.current.map((label, index): [string, string] => [`n${String(index)}`, label.name])]
  const names: Record<string, string> = Object.fromEntries(entries)
  const result = await ctx.githubHttp(repoGraphqlRequest(documentFor(request), params.repo, names))
  const body = bodyOf(result)
  const verdict = classifyFailure(result, body === undefined ? undefined : parseEnvelope(body))
  if (verdict.kind !== 'ok' || body === undefined) return { ok: false, message: verdict.kind === 'ok' ? 'GitHub sent no reply' : verdict.message }
  return parseLabelFacts(body, request)
}
