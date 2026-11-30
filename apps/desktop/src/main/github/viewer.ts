import type { GitHubReadContext } from '@/main/github/context'
import { bodyOf, classifyFailure, parseEnvelope } from '@/main/github/envelope'
import { graphqlRequest } from '@/main/github/request'
import type { ViewerLoginRead } from '@/types/tracker'

const VIEWER = 'query Viewer { viewer { login } }'

/** The signed-in login, read once per app run; a failed read is never cached. */
export function createViewerReader(ctx: GitHubReadContext): () => Promise<ViewerLoginRead> {
  let cached: string | null = null
  return async () => {
    if (cached !== null) return { ok: true, login: cached }
    const result = await ctx.githubHttp(graphqlRequest(VIEWER, {}))
    const text = bodyOf(result)
    const parsed = text === undefined ? undefined : parseEnvelope(text)
    const verdict = classifyFailure(result, parsed)
    if (verdict.kind !== 'ok') return { ok: false, kind: verdict.kind, message: verdict.message }
    const viewer = parsed?.ok === true ? parsed.value.data?.viewer : undefined
    const login = typeof viewer === 'object' && viewer !== null ? (viewer as Record<string, unknown>).login : undefined
    if (typeof login !== 'string' || login === '') return { ok: false, kind: 'no-data', message: "could not resolve the signed-in account's login" }
    cached = login
    return { ok: true, login }
  }
}
