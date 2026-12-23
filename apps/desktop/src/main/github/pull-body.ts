// The current description of one pull request, read live so an edit starts from what a reviewer sees.
import type { GitHubReadContext } from '@/main/github/context'
import { parse } from '@/main/github/allow'
import { describeHttp } from '@/main/github/envelope'
import { restRequest } from '@/main/github/request'
import type { GitHubRepoRef } from '@/types/github'

export type PullBodyRead = { readonly ok: true; readonly body: string } | { readonly ok: false; readonly message: string }

export async function readPrBody(ctx: GitHubReadContext, repo: GitHubRepoRef, number: number): Promise<PullBodyRead> {
  const read = await ctx.githubHttp(restRequest(`repos/${repo.owner}/${repo.name}/pulls/${String(number)}`, undefined, repo))
  if (!read.ok) return { ok: false, message: describeHttp(read) }
  const parsed = parse(read.body)
  const body = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>)['body'] : undefined
  return { ok: true, body: typeof body === 'string' ? body : '' }
}
