import type { Platform } from '@/main/platform'
import type { ViewerLoginRead } from '@/types/tracker'
import { createGithubTracker } from '@/main/github/tracker'
import type { StateEngine } from '@/main/pipeline/context'
import type { SessionReader } from '@/types/sessions'
import { readSessionState } from '@/main/sessions/adapter'
import { createSdkSessionReader } from '@/main/sessions/reader'
import { createTailStore } from '@/main/sessions/tail'
import { runSearch } from '@/main/sessions/search/query'
import { projectFromCache } from '@/main/pipeline/board/read'
import { createSourceCache, recordGithubFailure, recordItemStates, refreshDenials, refreshGithub, refreshSessions, refreshWorktrees } from '@/main/pipeline/board/sources'
import type { GitHubRepoRef } from '@/types/github'

type EngineContext = Pick<Platform, 'git' | 'ghWrite' | 'githubHttp' | 'githubConditional' | 'sdk' | 'fs' | 'clock' | 'claudeHome'> & {
  /** Absent in the in-process fallback, which has no app data directory; transcripts then show a stage session's first message as it is. */
  readonly stagePromptsDir?: string
  /** Absent in the headless worker thread, which has no identity service; tracker reads that require a signed-in login resolve as `no-data`. */
  readonly operatorLogin?: () => Promise<ViewerLoginRead>
  /** Seeds the worker's token cache before a GitHub read; called with the token main resolved for this repo. Absent in the in-process engine where tokens are resolved directly. */
  readonly seedToken?: (repo: GitHubRepoRef, token: string) => void
}

/** Owns the source cache and every CPU-bound read; the worker runs exactly this. */
export function createInProcessEngine(ctx: EngineContext, reader: SessionReader = createSdkSessionReader(ctx.sdk)): StateEngine {
  const cache = createSourceCache()
  const tails = createTailStore(ctx, ctx.stagePromptsDir)
  const now = (): Date => ctx.clock.now()
  const operatorLogin: () => Promise<ViewerLoginRead> = ctx.operatorLogin ?? (() => Promise.resolve({ ok: false, kind: 'no-data', message: 'not signed in to GitHub' }))
  const tracker = createGithubTracker({ githubHttp: ctx.githubHttp, githubConditional: ctx.githubConditional, ghWrite: ctx.ghWrite, git: ctx.git, fs: ctx.fs, clock: ctx.clock, operatorLogin })
  const boardCtx = { githubHttp: ctx.githubHttp, clock: ctx.clock, tracker, operatorLogin }

  return {
    refreshSessions: ({ repos }) => refreshSessions(ctx, cache, { repos, reader }),
    refreshWorktrees: ({ repoId, repoRoot, ticketPrefix }) => refreshWorktrees(ctx, cache, { repoId, repoRoot, ticketPrefix }),
    refreshDenials: ({ repoId, repoRoot }) => refreshDenials(ctx, cache, { repoId, repoRoot }),
    refreshGithub: ({ repoId, repo, vocabulary, integration, tracked, openHeads, issues, token }) => {
      if (token !== undefined) ctx.seedToken?.(repo, token)
      const worktrees = cache.worktrees.get(repoId)
      const worktreeEntries = worktrees?.ok ? worktrees.entries : []
      const agents = cache.sessions?.ok ? cache.sessions.agents.filter((agent) => agent.repoId === repoId) : []
      return refreshGithub(boardCtx, cache, { repoId, repo, vocabulary, integration, tracked, openHeads, issues, worktreeEntries, agents })
    },
    recordGithubFailure: (params) => {
      recordGithubFailure(cache, params)
      return Promise.resolve()
    },
    recordItemStates: (params) => {
      recordItemStates(cache, params)
      return Promise.resolve()
    },
    precheckGithub: ({ repoId, repo, token }) => {
      if (token !== undefined) ctx.seedToken?.(repo, token)
      return tracker.precheck({ repoId, repo })
    },
    project: ({ repositories, views }) => Promise.resolve(projectFromCache(cache, repositories, now, views)),
    scanSessions: ({ repos }) => readSessionState(ctx, { repos, reader }),
    listSessions: () => reader(),
    search: (request) => runSearch(ctx, request),
    tailOpen: (request) => tails.openTail(request),
    tailPoll: (request) => tails.pollTail(request),
    tailClose: (request) => {
      tails.closeTail(request)
      return Promise.resolve()
    },
    forgetRepo: ({ repoId }) => {
      tracker.forget(repoId)
      return Promise.resolve()
    },
  }
}
