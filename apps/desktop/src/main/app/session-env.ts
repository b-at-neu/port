// Composition root: may import both linear and github layers.
import { linearSessionEnv } from '@/main/linear/session-env'
import { bridgeSessionEnv } from '@/main/github/bridge/session-env'
import { isReadyEntry, type Repos } from '@/main/repos'
import type { Platform } from '@/main/platform'
import type { GitHubRepoRef } from '@/types/github'
import type { TokenBridge } from '@/types/token-bridge'
import type { ReadyEntry } from '@/types/actions'
import type { RepoId } from '@/utils/repos'

export type SessionEnvCtx = Pick<Platform, 'fs' | 'secrets' | 'which' | 'env'> & {
  readonly repos: Pick<Repos, 'list'>
  readonly bin: string
  readonly userData: string
}

/** From the app's registry, never from the checkout: a branch can rewrite its own config. */
export async function registeredEntry(repos: Pick<Repos, 'list'>, repoId: RepoId): Promise<ReadyEntry | null> {
  const listed = await repos.list()
  if (!listed.ok) return null
  return listed.repositories.filter(isReadyEntry).find((candidate) => candidate.id === repoId) ?? null
}

async function registeredRepo(repos: Pick<Repos, 'list'>, repoId: RepoId): Promise<GitHubRepoRef | null> {
  const entry = await registeredEntry(repos, repoId)
  return entry === null ? null : { owner: entry.config.owner, name: entry.config.name }
}

/** The SDK `env` for a session in `cwd`, merging Linear and bridge deltas over `ctx.env`. Returns `null` to inherit the process environment. */
export async function sessionEnvFor(ctx: SessionEnvCtx, bridge: TokenBridge, cwd: string, repoId: RepoId | null): Promise<Readonly<Record<string, string | undefined>> | null> {
  const [linearDelta, bridgeDelta] = await Promise.all([
    linearSessionEnv(ctx, cwd),
    // An unresolvable repository still gets the bridge env: skipping it would leave the operator's own login.
    repoId === null ? null : registeredRepo(ctx.repos, repoId).then((repo) => bridgeSessionEnv(ctx, bridge, repo)),
  ])
  if (linearDelta === null && bridgeDelta === null) return null
  return { ...ctx.env, ...linearDelta, ...bridgeDelta }
}
