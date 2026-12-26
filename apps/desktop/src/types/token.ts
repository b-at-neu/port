import type { GitHubRepoRef } from '@/types/github'

/** The result of minting an installation token for a repository. `installUrl` is set when the App is not installed. */
export type InstallationTokenRead =
  | { readonly ok: true; readonly token: string; readonly expiresAt: string }
  | { readonly ok: false; readonly kind: 'signed-out' | 'app-not-installed' | 'service-unreachable' | 'forbidden'; readonly message: string; readonly installUrl?: string }

/** Supplies per-repo installation tokens; `refresh` forces a re-mint bypassing any cache. */
export interface TokenProvider {
  get(repo: GitHubRepoRef, opts?: { readonly refresh?: boolean }): Promise<InstallationTokenRead>
}

/** The renderer-safe result of an on-demand install-status probe for one repository. */
export type AppInstallStatus =
  | { readonly kind: 'installed' }
  | { readonly kind: 'not-installed'; readonly installUrl: string | null }
  | { readonly kind: 'service-unreachable' }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'no-access' }

/** The result of a token-service reachability ping. `checkedAt` is an ISO string. */
export interface TokenServiceStatus {
  readonly reachable: boolean
  readonly checkedAt: string
}
