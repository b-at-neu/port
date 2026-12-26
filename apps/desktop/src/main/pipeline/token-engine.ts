// Wraps a StateEngine to pre-resolve an installation token for every GitHub dispatch, short-circuiting typed failures before the worker is involved.
import type { StateEngine } from '@/main/pipeline/context'
import type { TokenProvider } from '@/types/token'
import type { GitHubRepoRef, PipelineFailureKind } from '@/types/github'

/** Returns a `RepoTokenedEngine` that resolves the installation token before each GitHub dispatch and short-circuits `app-not-installed` / `service-unreachable` failures. */
export function withRepoTokens(engine: StateEngine, cache: TokenProvider): StateEngine {
  async function resolveToken(repo: GitHubRepoRef): Promise<{ readonly ok: true; readonly token: string } | { readonly ok: false; readonly message: string; readonly failureKind: PipelineFailureKind }> {
    const result = await cache.get(repo)
    if (result.ok) return { ok: true, token: result.token }
    const failureKind: PipelineFailureKind = (() => {
      switch (result.kind) {
        case 'app-not-installed': return 'app-not-installed'
        case 'service-unreachable': return 'service-unreachable'
        case 'signed-out': return 'unauthenticated'
        case 'forbidden': return 'forbidden'
      }
    })()
    return { ok: false, message: result.message, failureKind }
  }

  return {
    ...engine,
    async refreshGithub(params) {
      const at = new Date().toISOString()
      const token = await resolveToken(params.repo)
      if (!token.ok) {
        // The board projects from the source cache, so the failure has to land there to be named.
        await engine.recordGithubFailure({ repoId: params.repoId, kind: token.failureKind, message: token.message, at })
        return { ok: false, at, error: token.message, failureKind: token.failureKind }
      }
      return engine.refreshGithub({ ...params, token: token.token })
    },
    async precheckGithub(params) {
      const at = new Date().toISOString()
      const token = await resolveToken(params.repo)
      if (!token.ok) return { ok: false, at, error: token.message }
      return engine.precheckGithub({ ...params, token: token.token })
    },
  }
}
