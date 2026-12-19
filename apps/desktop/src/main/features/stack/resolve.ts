// `stack.retryLink` — the Needs-you "Retry link" write. Re-reads this repository's own dispatch status and the
// stack-link memo, never trusting what the renderer already saw.
import type { RepoId } from '@/utils/repos'
import type { StackRetryLinkResult } from '@/types/dispatch'
import type { DispatchLive } from '@/main/dispatch/context'

export interface RetryLinkContext {
  readonly live: {
    readonly dispatcher: Pick<DispatchLive['dispatcher'], 'status'>
    readonly watcher: Pick<DispatchLive['watcher'], 'republish'>
    readonly memos: Pick<DispatchLive['memos'], 'stackLinkMemo'>
  }
}

export function resolveRetryLink(ctx: RetryLinkContext, request: { readonly repoId: RepoId; readonly number: number }): StackRetryLinkResult {
  const { repoId, number } = request
  const owner = ctx.live.dispatcher.status().find((s) => s.repoId === repoId)?.owner ?? 'none'
  if (owner !== 'app') return { kind: 'not-owned' }

  const failed = ctx.live.memos.stackLinkMemo.failures(repoId).some((failure) => failure.number === number)
  if (!failed) return { kind: 'not-failed' }

  ctx.live.memos.stackLinkMemo.clear(repoId, number)
  ctx.live.watcher.republish()
  return { kind: 'ok' }
}
