// fetchTicketContext: one issue in any state with its labels, newest comments and links, in one round trip.
import type { GitHubReadContext } from '@/main/github/context'
import { bodyOf, classifyFailure, parseEnvelope } from '@/main/github/envelope'
import { fieldListOf } from '@/main/github/map'
import { repoGraphqlRequest } from '@/main/github/request'
import { toLinkList, toParentRead } from '@/main/github/tracker/backlog-detail'
import { blockedByField, blockingField, subIssuesField } from '@/main/github/tracker/query'
import type { ItemNumberParams } from '@/types/tracker'
import type { TicketComment, TicketCommentsRead, TicketContextResponse } from '@/types/ticket-read'

const LABEL_PAGE_SIZE = 50
const COMMENT_PAGE_SIZE = 20
const DEGRADABLE_FIELDS = new Set(['comments', 'parent', 'subIssues', 'blockedBy', 'blocking'])

function buildQuery(number: number): string {
  const issueFields = [
    'number title url state body',
    `labels(first: ${LABEL_PAGE_SIZE}) { nodes { name } }`,
    `comments(last: ${COMMENT_PAGE_SIZE}) { totalCount nodes { author { login } createdAt body } }`,
    'parent { number title url state }',
    subIssuesField(),
    blockedByField(),
    blockingField(),
  ].join(' ')
  return [
    'query($owner: String!, $name: String!) {',
    '  repository(owner: $owner, name: $name) {',
    `    detail: issueOrPullRequest(number: ${number}) { __typename ... on Issue { ${issueFields} } ... on PullRequest { number } }`,
    '  }',
    '}',
  ].join('\n')
}

function commentOf(node: unknown): TicketComment | undefined {
  if (typeof node !== 'object' || node === null) return undefined
  const raw = node as Record<string, unknown>
  const login = (raw.author as { login?: unknown } | null | undefined)?.login
  return { author: typeof login === 'string' ? login : null, createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '', body: typeof raw.body === 'string' ? raw.body : '' }
}

function toComments(value: unknown, errored: boolean): TicketCommentsRead {
  const failure: TicketCommentsRead = { ok: false, reason: "GitHub reported an error reading this issue's comments" }
  if (errored) return failure
  const connection = (typeof value === 'object' && value !== null ? value : {}) as { totalCount?: unknown; nodes?: unknown }
  if (typeof connection.totalCount !== 'number' || !Array.isArray(connection.nodes)) return failure
  return { ok: true, items: connection.nodes.map(commentOf).filter((comment): comment is TicketComment => comment !== undefined), total: connection.totalCount }
}

/** A closed issue reads like an open one; a pull request or a missing number is `issue-missing`, and only the five link fields degrade alone. */
export async function fetchTicketContext(ctx: GitHubReadContext, params: ItemNumberParams): Promise<TicketContextResponse> {
  const fetchedAt = ctx.clock.now().toISOString()
  const { number } = params
  const slug = `${params.repo.owner}/${params.repo.name}`
  const result = await ctx.githubHttp(repoGraphqlRequest(buildQuery(number), params.repo))

  const text = bodyOf(result)
  const parsed = text !== undefined ? parseEnvelope(text) : undefined
  const verdict = classifyFailure(result, parsed)
  if (verdict.kind !== 'ok') return { ok: false, kind: verdict.kind, message: verdict.message, fetchedAt }
  if (parsed === undefined || !parsed.ok) return { ok: false, kind: 'no-data', message: 'internal: an ok verdict without a parsed envelope', fetchedAt }

  const { value } = parsed
  const repository = value.data?.repository as Readonly<Record<string, unknown>> | null | undefined
  if (repository === undefined || repository === null) return { ok: false, kind: 'no-data', message: 'internal: an ok verdict without usable repository data', fetchedAt }
  const errors = (value.errors ?? []).filter((error) => error.path?.[0] === 'repository' && error.path[1] === 'detail')

  const nodeError = errors.find((error) => error.path?.length === 2)
  if (nodeError !== undefined) {
    if (nodeError.type === 'NOT_FOUND') return { ok: false, kind: 'issue-missing', message: `#${number} does not exist in ${slug}`, fetchedAt }
    return { ok: false, kind: 'no-data', message: `GitHub reported an error reading #${number}: ${nodeError.message ?? 'no detail'}`, fetchedAt }
  }

  const node = repository.detail
  if (typeof node !== 'object' || node === null) return { ok: false, kind: 'issue-missing', message: `#${number} does not exist in ${slug}`, fetchedAt }
  const raw = node as Record<string, unknown>
  if (raw.__typename === 'PullRequest') return { ok: false, kind: 'issue-missing', message: `#${number} is a pull request, not an issue`, fetchedAt }

  const erroredFields = new Set<string>()
  for (const error of errors) {
    const field = error.path?.[2]
    if (typeof field !== 'string' || !DEGRADABLE_FIELDS.has(field)) {
      return { ok: false, kind: 'no-data', message: `GitHub reported an error reading #${number}: ${error.message ?? 'no detail'}`, fetchedAt }
    }
    erroredFields.add(field)
  }

  return {
    ok: true,
    ticket: {
      number: typeof raw.number === 'number' ? raw.number : number,
      title: typeof raw.title === 'string' ? raw.title : '',
      url: typeof raw.url === 'string' ? raw.url : '',
      state: raw.state === 'OPEN' ? 'OPEN' : 'CLOSED',
      body: typeof raw.body === 'string' ? raw.body : '',
      labels: fieldListOf(raw.labels, 'name'),
      comments: toComments(raw.comments, erroredFields.has('comments')),
      parent: toParentRead(raw.parent, erroredFields.has('parent')),
      children: toLinkList(raw.subIssues, erroredFields.has('subIssues'), 'sub-issues'),
      blockedBy: toLinkList(raw.blockedBy, erroredFields.has('blockedBy'), 'blockers'),
      blocking: toLinkList(raw.blocking, erroredFields.has('blocking'), 'blocked issues'),
    },
    fetchedAt,
  }
}
