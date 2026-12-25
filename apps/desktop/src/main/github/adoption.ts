// What GitHub knows that adoption needs: which labels exist, what recently merged where, and whether a ruleset protects a branch. Read only.
import type { GitHubReadContext } from '@/main/github/context'
import { bodyOf, classifyFailure, parseEnvelope } from '@/main/github/envelope'
import { repoGraphqlRequest, restRequest } from '@/main/github/request'
import type { GitHubRepoRef } from '@/types/github'
import { isSafeRef } from '@/utils/adoption'

export interface AdoptionFacts {
  readonly labels: { readonly existing: readonly string[]; readonly missing: readonly string[] } | null
  readonly merged: readonly { readonly base: string; readonly head: string }[] | null
  readonly problem: string | null
}

const UNREAD: AdoptionFacts = { labels: null, merged: null, problem: null }

function documentFor(count: number): string {
  const variables = Array.from({ length: count }, (_, index) => `$l${index}: String!`).join(', ')
  const lookups = Array.from({ length: count }, (_, index) => `l${index}: label(name: $l${index}) { name }`).join(' ')
  return `query AdoptionFacts($owner: String!, $name: String!, ${variables}) { repository(owner: $owner, name: $name) { ${lookups} merged: pullRequests(states: MERGED, first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { baseRefName headRefName } } } }`
}

function objectOf(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Readonly<Record<string, unknown>>) : null
}

/** Only an alias named in `errors[].path` is unavailable; an error with no path makes every alias untrustworthy. */
export function parseAdoptionFacts(body: string, labelNames: readonly string[]): AdoptionFacts {
  const envelope = parseEnvelope(body)
  if (!envelope.ok) return { ...UNREAD, problem: "GitHub's reply wasn't JSON" }
  const { data, errors = [] } = envelope.value
  const repository = objectOf(data?.repository)
  if (repository === null) return { ...UNREAD, problem: 'the response carried no repository' }

  const anonymous = errors.some((error) => error.path === undefined || error.path[0] !== 'repository' || typeof error.path[1] !== 'string')
  const failed = new Set(errors.map((error) => error.path?.[1]))
  const problem = errors.length > 0 ? (errors[0]?.message ?? 'GitHub reported an error') : null
  if (anonymous) return { ...UNREAD, problem }

  const labelFailed = labelNames.some((_, index) => failed.has(`l${index}`))
  const labels = labelFailed
    ? null
    : {
        existing: labelNames.filter((_, index) => objectOf(repository[`l${index}`]) !== null),
        missing: labelNames.filter((_, index) => objectOf(repository[`l${index}`]) === null),
      }

  const nodes = objectOf(repository.merged)?.nodes
  const merged =
    failed.has('merged') || !Array.isArray(nodes)
      ? null
      : nodes.flatMap((node: unknown) => {
          const pr = objectOf(node)
          return typeof pr?.baseRefName === 'string' && typeof pr.headRefName === 'string' ? [{ base: pr.baseRefName, head: pr.headRefName }] : []
        })
  return { labels, merged, problem }
}

/** One GraphQL call for the label lookups and the recent merged pull requests. */
export async function readAdoptionFacts(ctx: GitHubReadContext, params: { readonly repo: GitHubRepoRef; readonly labelNames: readonly string[] }): Promise<AdoptionFacts> {
  const extra = Object.fromEntries(params.labelNames.map((name, index) => [`l${index}`, name]))
  const result = await ctx.githubHttp(repoGraphqlRequest(documentFor(params.labelNames.length), params.repo, extra))
  const body = bodyOf(result)
  const verdict = classifyFailure(result, body === undefined ? undefined : parseEnvelope(body))
  if (verdict.kind !== 'ok' || body === undefined) return { ...UNREAD, problem: verdict.kind === 'ok' ? 'GitHub sent no reply' : verdict.message }
  return parseAdoptionFacts(body, params.labelNames)
}

/** Whether any ruleset applies to the branch; null when GitHub could not say. Classic branch protection is not read. */
export async function readMergeBranchProtected(ctx: GitHubReadContext, params: { readonly repo: GitHubRepoRef; readonly branch: string }): Promise<boolean | null> {
  if (!isSafeRef(params.branch)) return null
  const encoded = params.branch.split('/').map(encodeURIComponent).join('/')
  const result = await ctx.githubHttp(restRequest(`repos/${params.repo.owner}/${params.repo.name}/rules/branches/${encoded}`, undefined, params.repo))
  if (!result.ok) return null
  return parseRules(result.body)
}

export function parseRules(body: string): boolean | null {
  try {
    const rules: unknown = JSON.parse(body)
    return Array.isArray(rules) ? rules.length > 0 : null
  } catch {
    return null
  }
}
