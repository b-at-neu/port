// readItemStates — the state of many issues or pull requests in one aliased round trip.
import type { ItemStateName, ItemStatesRead } from '@/types/github'
import type { ItemRefsParams } from '@/types/tracker'
import type { GitHubReadContext } from '@/main/github/context'
import { bodyOf, classifyFailure, parseEnvelope } from '@/main/github/envelope'
import { repoGraphqlRequest } from '@/main/github/request'
import { refKey } from '@/utils/pipeline/item-ref'

function stateOf(node: unknown): ItemStateName | null {
  if (typeof node !== 'object' || node === null) return null
  const state = (node as Record<string, unknown>).state
  return state === 'OPEN' || state === 'CLOSED' || state === 'MERGED' ? state : null
}

/** An alias named in `errors[].path`, or one that came back absent, maps to `null` — a failure to read an item never reads as done. */
export async function readItemStates(ctx: GitHubReadContext, params: ItemRefsParams): Promise<ItemStatesRead> {
  const states = new Map<string, ItemStateName | null>()
  if (params.refs.length === 0) return { ok: true, states }

  const numbers = [...new Set(params.refs.map((ref) => ref.number))]
  const aliases = numbers.map((n) => `n${String(n)}: issueOrPullRequest(number: ${String(n)}) { __typename ... on Issue { state } ... on PullRequest { state } }`)
  const document = ['query($owner: String!, $name: String!) {', '  repository(owner: $owner, name: $name) {', `    ${aliases.join(' ')}`, '  }', '}'].join('\n')

  const result = await ctx.githubHttp(repoGraphqlRequest(document, params.repo))
  const text = bodyOf(result)
  const parsed = text !== undefined ? parseEnvelope(text) : undefined
  const verdict = classifyFailure(result, parsed)
  if (verdict.kind !== 'ok') return { ok: false, kind: verdict.kind, message: verdict.message }
  if (parsed === undefined || !parsed.ok) return { ok: false, kind: 'unparseable', message: "GitHub's reply wasn't JSON" }

  const body = parsed.value
  const repository = (body.data?.repository ?? {}) as Readonly<Record<string, unknown>>
  const errored = new Set((body.errors ?? []).map((error) => error.path?.[1]))
  for (const ref of params.refs) {
    const alias = `n${String(ref.number)}`
    states.set(refKey(ref), errored.has(alias) ? null : stateOf(repository[alias]))
  }
  return { ok: true, states }
}
