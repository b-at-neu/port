import type { GitHubRepoRef } from '@/types/github'

export interface BridgeScope {
  readonly owner: string
  readonly name: string
}

/** The per-run loopback channel that hands out installation tokens one call at a time. */
export interface TokenBridge {
  /** `http://127.0.0.1:<port>` — available once the server is listening. */
  readonly url: string
  /** Returns the per-repo secret, memoised per `owner/name`. */
  secretFor(repo: GitHubRepoRef): string
  close(): Promise<void>
}
