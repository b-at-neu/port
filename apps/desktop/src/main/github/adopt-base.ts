// The adoption read: the integration head, the files adoption would write at that exact oid, and any open `port/adopt` pull request. Any failed read fails the whole read, because a file read as absent would let a builder overwrite the repository's own.
import type { BranchHead } from '@/types/release'
import type { GitHubRepoRef } from '@/types/github'
import type { GitHubReadContext } from '@/main/github/context'
import { headOf, parse, prOf } from '@/main/github/allow'
import { describeHttp } from '@/main/github/envelope'
import { RAW_ACCEPT, restRequest } from '@/main/github/request'

const SAFE_REF = /^[A-Za-z0-9._/-]+$/

export const ADOPT_BRANCH = 'port/adopt'

export type AdoptBaseRead =
  | { readonly ok: true; readonly head: BranchHead; readonly texts: Readonly<Record<string, string | null>>; readonly openPr: { readonly number: number; readonly url: string } | null }
  | { readonly ok: false; readonly message: string }

export function isSafeRef(name: string): boolean {
  return SAFE_REF.test(name)
}

/** A 404 on a file reads as `null`; any other failure fails the read, naming the path. */
export async function readAdoptBase(ctx: GitHubReadContext, params: { readonly repo: GitHubRepoRef; readonly integration: string; readonly paths: readonly string[] }): Promise<AdoptBaseRead> {
  if (!isSafeRef(params.integration)) return { ok: false, message: `${params.integration} isn't a branch name port will read` }
  const slug = `${params.repo.owner}/${params.repo.name}`

  const headRead = await ctx.githubHttp(restRequest(`repos/${slug}/commits/${params.integration}`))
  if (!headRead.ok) return { ok: false, message: describeHttp(headRead) }
  const head = headOf(parse(headRead.body))
  if (head === null) return { ok: false, message: "GitHub's commit read wasn't the expected shape" }

  const texts: Record<string, string | null> = {}
  for (const path of params.paths) {
    const encoded = path.split('/').map(encodeURIComponent).join('/')
    const file = await ctx.githubHttp(restRequest(`repos/${slug}/contents/${encoded}?ref=${head.oid}`, RAW_ACCEPT))
    if (file.ok) texts[path] = file.body
    else if (file.kind === 'http-not-found') texts[path] = null
    else return { ok: false, message: `${path}: ${describeHttp(file)}` }
  }

  const headRef = encodeURIComponent(`${params.repo.owner}:${ADOPT_BRANCH}`)
  const prs = await ctx.githubHttp(restRequest(`repos/${slug}/pulls?head=${headRef}&state=open&per_page=1`))
  if (!prs.ok) return { ok: false, message: describeHttp(prs) }
  return { ok: true, head, texts, openPr: prOf(parse(prs.body)) }
}
