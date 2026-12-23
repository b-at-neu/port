// The ticket a pull request belongs to, for the budget gate. Stays in main/github/, the app's only GitHub reader.
import { describeHttp } from '@/main/github/envelope'
import { restRequest } from '@/main/github/request'
import { splitRepo } from '@/main/github/writes/apply'
import type { GitHubReadContext } from '@/main/github/context'
import type { IssueForPr } from '@/utils/tickets/budget-ledger'
import { ticketKey } from '@/utils/tickets/key'
import { ticketOfPullRequest } from '@/utils/tickets/pull-request'

interface PullReply {
  readonly body?: unknown
  readonly title?: unknown
  readonly head?: { readonly ref?: unknown } | null
}

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null)

export async function issueForPr(ctx: GitHubReadContext, params: { readonly repo: string; readonly ticketPrefix: string; readonly pr: number }): Promise<IssueForPr> {
  const pr = String(params.pr)
  const repoRef = splitRepo(params.repo)
  const result = await ctx.githubHttp(restRequest(`repos/${params.repo}/pulls/${pr}`, undefined, repoRef))
  if (!result.ok) return { ok: false, why: `could not read PR #${pr}: ${describeHttp(result)}` }
  let reply: PullReply
  try {
    reply = JSON.parse(result.body) as PullReply
  } catch {
    return { ok: false, why: `could not read PR #${pr}: GitHub's reply wasn't JSON` }
  }
  const issue = ticketOfPullRequest(params.ticketPrefix, { body: textOrNull(reply.body), title: textOrNull(reply.title), headRefName: textOrNull(reply.head?.ref) })
  if (issue === null) {
    const key = ticketKey(params.ticketPrefix, 'N')
    return { ok: false, why: `PR #${pr} names no ticket — expected \`Closes ${key}\` in the body, or a branch or title starting \`${key}\`.` }
  }
  return { ok: true, issue }
}
