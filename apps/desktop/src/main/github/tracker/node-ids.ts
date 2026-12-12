// The GraphQL node ids of issues by number, which the sub-issue and blocked-by mutations take instead of numbers.
import { bodyOf, classifyFailure, parseEnvelope } from '@/main/github/envelope'
import type { GitHubReadContext } from '@/main/github/context'
import { repoGraphqlRequest } from '@/main/github/request'
import type { GitHubRepoRef } from '@/types/github'
import type { GhWriteFailureKind } from '@/types/writes'

export type NodeIdsRead =
  | { readonly ok: true; readonly ids: ReadonlyMap<number, string> }
  | { readonly ok: false; readonly kind: 'not-found'; readonly number: number }
  | { readonly ok: false; readonly kind: 'failed'; readonly classification: GhWriteFailureKind; readonly message: string }

const WRITE_KINDS: ReadonlySet<string> = new Set(['not-found', 'cwd-missing', 'signalled', 'timeout', 'output-too-large', 'spawn-failed', 'unauthenticated', 'rate-limited', 'forbidden', 'http-not-found', 'network'])

const failed = (kind: string, message: string): NodeIdsRead => ({ ok: false, kind: 'failed', classification: WRITE_KINDS.has(kind) ? (kind as GhWriteFailureKind) : 'unknown', message })

/** Only an alias named in `errors[].path`, or one that came back null, is unavailable; the rest of the reply stays usable. */
export async function readNodeIds(ctx: GitHubReadContext, repo: GitHubRepoRef, numbers: readonly number[]): Promise<NodeIdsRead> {
  const aliases = numbers.map((number, index) => ({ number, alias: `n${String(index)}` }))
  const document = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${aliases.map(({ number, alias }) => `${alias}: issue(number: ${String(number)}) { id }`).join(' ')} } }`
  const result = await ctx.githubHttp(repoGraphqlRequest(document, repo))
  const text = bodyOf(result)
  const parsed = text === undefined ? undefined : parseEnvelope(text)
  const verdict = classifyFailure(result, parsed)
  if (verdict.kind !== 'ok') return failed(verdict.kind, verdict.message)
  if (parsed === undefined || !parsed.ok) return failed('unknown', 'an ok verdict without a parsed envelope')
  const repository = parsed.value.data?.['repository'] as Readonly<Record<string, unknown>> | null | undefined
  if (repository === undefined || repository === null) return failed('unknown', 'the reply carried no repository')
  const errored = new Set<string>()
  for (const error of parsed.value.errors ?? []) {
    const alias = error.path?.[1]
    if (typeof alias === 'string') errored.add(alias)
  }
  const ids = new Map<number, string>()
  for (const { number, alias } of aliases) {
    const node = repository[alias]
    const id = typeof node === 'object' && node !== null ? (node as Record<string, unknown>)['id'] : undefined
    if (errored.has(alias) || typeof id !== 'string') return { ok: false, kind: 'not-found', number }
    ids.set(number, id)
  }
  return { ok: true, ids }
}
