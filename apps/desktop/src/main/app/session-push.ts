// Composition root: resolves which repository a session may push to, then hands the push to the writer.
import { registeredEntry } from '@/main/app/session-env'
import { pushBranch } from '@/main/github/writes/push-branch'
import { git } from '@/main/platform/git'
import type { Platform } from '@/main/platform'
import type { Repos } from '@/main/repos'
import type { PushRequest, PushResult } from '@/types/push'

export type SessionPushCtx = Pick<Platform, 'ghWrite' | 'clock' | 'paths'> & {
  readonly repos: Pick<Repos, 'list'>
}

export async function pushSessionBranch(ctx: SessionPushCtx, request: PushRequest): Promise<PushResult> {
  const { repoId, cwd, env, branch } = request
  const entry = repoId === null ? null : await registeredEntry(ctx.repos, repoId)
  if (repoId === null || entry === null) return { kind: 'refused', reason: 'unregistered', branch }
  const { repo, branches } = entry.config
  const protectedBranches = branches.production === null ? [branches.integration] : [branches.integration, branches.production]
  const target = { repo, repoId, cwd, env, protectedBranches, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp }
  return pushBranch({ ghWrite: ctx.ghWrite, clock: ctx.clock, git }, target, branch)
}
