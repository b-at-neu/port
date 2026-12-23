// Wraps a StateEngine to pre-resolve an installation token for every GitHub dispatch, short-circuiting typed failures before the worker is involved.
import type { StateEngine } from '@/main/pipeline/context'
import type { TokenProvider } from '@/types/token'
import type { GitHubRepoRef } from '@/types/github'

/** Returns a `RepoTokenedEngine` that resolves the installation token before each GitHub dispatch and short-circuits `app-not-installed` / `service-unreachable` failures. */
export function withRepoTokens(engine: StateEngine, cache: TokenProvider): StateEngine {
  async function resolveToken(repo: GitHubRepoRef, at: string): Promise<{ readonly ok: true; readonly token: string } | { readonly ok: false; readonly outcome: Awaited<ReturnType<StateEngine['refreshGithub']>> }> {
    const result = await cache.get(repo)
    if (result.ok) return { ok: true, token: result.token }
    return {
      ok: false,
      outcome: { ok: false, at, error: result.message },
    }
  }

  return {
    ...engine,
    async refreshGithub(params) {
      const at = new Date().toISOString()
      const token = await resolveToken(params.repo, at)
      if (!token.ok) return token.outcome
      return engine.refreshGithub({ ...params, token: token.token })
    },
    async precheckGithub(params) {
      const at = new Date().toISOString()
      const token = await resolveToken(params.repo, at)
      if (!token.ok) return { ok: false, at, error: token.outcome.error }
      return engine.precheckGithub({ ...params, token: token.token })
    },
  }
}
