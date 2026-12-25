import type { GitHubRepoRef } from '@/types/github'

/** The result of minting an installation token for a repository. `installUrl` is set when the App is not installed. */
export type InstallationTokenRead =
  | { readonly ok: true; readonly token: string; readonly expiresAt: string }
  | { readonly ok: false; readonly kind: 'signed-out' | 'app-not-installed' | 'service-unreachable' | 'forbidden'; readonly message: string; readonly installUrl?: string }

/** Supplies per-repo installation tokens; `refresh` forces a re-mint bypassing any cache. */
export interface TokenProvider {
  get(repo: GitHubRepoRef, opts?: { readonly refresh?: boolean }): Promise<InstallationTokenRead>
}
