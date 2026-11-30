// Where a repository's issues are not on GitHub, main reads the issue half of the board and the change signal itself — the worker has no secret store and cannot call the tracker. GitHub repositories take the worker path unchanged.
import type { StateEngine, StateWriteContext } from '@/main/pipeline/context'
import type { ReadyEntry } from '@/types/actions'
import type { TrackedRef } from '@/types/pipeline-state'
import type { GithubPrecheckOutcome, RefreshOutcome } from '@/types/state'
import type { ItemRef } from '@/types/tracker'

type IssueHalfContext = Pick<StateWriteContext, 'tracker'> & { readonly live: { readonly engine: Pick<StateEngine, 'refreshGithub' | 'precheckGithub' | 'recordItemStates'> } }

export function repoRefOf(entry: ReadyEntry): { readonly owner: string; readonly name: string } {
  const [owner, name] = entry.config.repo.split('/')
  return { owner: owner ?? '', name: name ?? '' }
}

const hasOwnIssues = (entry: ReadyEntry): boolean => entry.config.tracker === 'linear'

/** The pull-request half always runs in the worker; the issue half runs there too unless the tracker is not GitHub. */
export async function refreshBoard(ctx: IssueHalfContext, entry: ReadyEntry, tracked: readonly TrackedRef[] | null): Promise<RefreshOutcome> {
  const { engine } = ctx.live
  const repo = repoRefOf(entry)
  const params = { repoId: entry.id, repo, vocabulary: entry.config.displayVocabulary, integration: entry.config.branches.integration, tracked, openHeads: hasOwnIssues(entry) }
  if (!hasOwnIssues(entry)) return engine.refreshGithub(params)

  const issues = await ctx.tracker.readBoardIssues({ repo, vocabulary: params.vocabulary, tracked: tracked?.filter((ref) => ref.kind === 'issue') ?? null })
  const outcome = await engine.refreshGithub({ ...params, issues })
  // The worker could not re-read the orphans through this tracker, so it hands their numbers back.
  if (outcome.orphans !== undefined) {
    const refs = outcome.orphans.map((number): ItemRef => ({ kind: 'issue', number }))
    await engine.recordItemStates({ repoId: entry.id, fetch: refs.length === 0 ? null : await ctx.tracker.readItemsByNumber({ repo, refs }) })
  }
  return outcome
}

/** Two signals, ORed: GitHub's ETag for the pull requests, and the tracker's own for the issues. Either one failing fails the check, which only backs off the precheck. */
export async function precheckRepo(ctx: IssueHalfContext, entry: ReadyEntry, target: { readonly repoId: ReadyEntry['id']; readonly repo: { readonly owner: string; readonly name: string } }): Promise<GithubPrecheckOutcome> {
  if (!hasOwnIssues(entry)) return ctx.live.engine.precheckGithub(target)
  const [pulls, issues] = await Promise.all([ctx.live.engine.precheckGithub(target), ctx.tracker.precheck(target)])
  if (!pulls.ok) return pulls
  if (!issues.ok) return issues
  return { ok: true, at: pulls.at > issues.at ? pulls.at : issues.at, changed: pulls.changed || issues.changed }
}
