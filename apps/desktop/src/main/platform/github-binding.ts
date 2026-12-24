// Binds the GitHub transports to a per-repo installation-token cache; one entry point per auth boundary.
import { githubClient, imageTransport } from '#app-route'
import { runCommand } from '@/main/platform/run'
import { gh } from '@/main/platform/gh'
import { createGitHubClient, createImageFetcher, createImageLru, API_BASE, TIMEOUT_MS, MAX_BYTES, IMAGE_MAX_BYTES, IMAGE_MAX_ENTRIES, IMAGE_TIMEOUT_MS } from '@/main/platform/github-http'
import type { ConditionalTransport, GhOptions, GhResult, GitHubTransport, ImageTransport } from '@/types/platform'
import type { GitHubRepoRef } from '@/types/github'
import type { TokenProvider } from '@/types/token'
import type { IdentityService } from '@/types/identity'

export interface GithubBinding {
  readonly githubHttp: GitHubTransport
  readonly githubConditional: ConditionalTransport
  readonly githubPublic: GitHubTransport
  readonly ghWrite: (repo: GitHubRepoRef, args: readonly string[], options?: GhOptions) => Promise<GhResult>
  readonly images: ImageTransport
}

export function createGithubBinding(provider: TokenProvider, identity?: IdentityService, fetch: typeof globalThis.fetch = globalThis.fetch): GithubBinding {
  const tokenFn = async (repo: GitHubRepoRef, refresh: boolean) => {
    const result = await provider.get(repo, { refresh })
    if (result.ok) return { ok: true as const, token: result.token }
    switch (result.kind) {
      case 'signed-out':
        return { ok: false as const, kind: 'unauthenticated' as const, status: null, body: '', message: result.message }
      case 'app-not-installed':
        return { ok: false as const, kind: 'app-not-installed' as const, status: null, body: '', message: result.message, installUrl: result.installUrl }
      case 'service-unreachable':
        return { ok: false as const, kind: 'service-unreachable' as const, status: null, body: '', message: result.message }
      case 'forbidden':
        return { ok: false as const, kind: 'forbidden' as const, status: null, body: '', message: result.message }
    }
  }

  const userTokenFn = async () => {
    if (identity === undefined) return { ok: false as const, kind: 'unauthenticated' as const, status: null, body: '', message: 'No identity service.' }
    const result = await identity.userToken()
    if (result.ok) return { ok: true as const, token: result.token }
    return { ok: false as const, kind: 'unauthenticated' as const, status: null, body: '', message: 'Not signed in.' }
  }

  const imageLru = createImageLru({ maxEntries: IMAGE_MAX_ENTRIES, maxBytes: IMAGE_MAX_BYTES })

  const client = githubClient(
    createGitHubClient({ fetch, token: tokenFn, apiBase: API_BASE, timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES }),
    runCommand
  )

  const rawImageFetch = createImageFetcher({ fetch, token: userTokenFn, lru: imageLru, maxBytes: IMAGE_MAX_BYTES, timeoutMs: IMAGE_TIMEOUT_MS })

  async function ghWrite(repo: GitHubRepoRef, args: readonly string[], options?: GhOptions): Promise<GhResult> {
    const tokenResult = await provider.get(repo)
    if (!tokenResult.ok) {
      switch (tokenResult.kind) {
        case 'signed-out':
          return { ok: false, kind: 'unauthenticated', stdout: '', stderr: tokenResult.message }
        case 'app-not-installed':
          return { ok: false, kind: 'forbidden', stdout: '', stderr: tokenResult.message }
        case 'service-unreachable':
          return { ok: false, kind: 'network', stdout: '', stderr: tokenResult.message }
        case 'forbidden':
          return { ok: false, kind: 'forbidden', stdout: '', stderr: tokenResult.message }
      }
    }
    return gh(args, { ...options, env: { ...process.env, GH_TOKEN: tokenResult.token } })
  }

  return {
    githubHttp: client.request,
    githubConditional: client.conditional,
    githubPublic: client.public,
    ghWrite,
    images: imageTransport(rawImageFetch),
  }
}
