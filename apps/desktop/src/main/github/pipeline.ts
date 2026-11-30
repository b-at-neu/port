// The pull-request half of the board read: a paged sweep whose first page also carries the
// integration branch's check history, tracked pull requests by number, then the per-PR details.
import type { GitHubReadContext } from '@/main/github/context'
import type { DisplayVocabulary } from '@/utils/labels/display'
import type { BoardPullsFetch, ClosedPull, GitHubRepoRef, OpenHead, PipelineItem } from '@/types/github'
import type { TrackedRef } from '@/types/pipeline-state'
import { applyItemDetails, mapPipelineItems, toIntegrationChecks } from '@/main/github/map'
import { buildPullDetailsQuery, buildPullSweepQuery, buildTrackedPullsQuery } from '@/main/github/query'
import { asRecord, readDetailChunks, readTrackedChunks, selectTracked, sweepSurface, type OkReply } from '@/main/github/sweep'

interface FetchBoardPullsParams {
  readonly repo: GitHubRepoRef
  readonly vocabulary: DisplayVocabulary
  /** `branches.integration`, whose recent check history rides on the sweep's first page. */
  readonly integration: string
  /** The store's pull-request refs: non-null makes them, not the swept labels, the set read. `null` is the label path. */
  readonly tracked: readonly TrackedRef[] | null
  /** Whether to also read the open pull request heads, which a Linear ticket's closers are derived from. */
  readonly openHeads: boolean
}

/** `null` when not requested, errored, malformed or truncated: an unread list adopts nothing and derives no closer. */
function readOpenHeads(first: OkReply, requested: boolean): readonly OpenHead[] | null {
  if (!requested || (first.errors ?? []).some((error) => error.path?.[1] === 'openHeads')) return null
  const connection = asRecord(first.repository.openHeads)
  const nodes = connection?.nodes
  if (!Array.isArray(nodes) || asRecord(connection?.pageInfo)?.hasNextPage !== false) return null
  return nodes.flatMap((node: unknown) => {
    const raw = asRecord(node)
    return typeof raw?.number === 'number' && typeof raw.headRefName === 'string' ? [{ number: raw.number, headRefName: raw.headRefName }] : []
  })
}

/** Every pull request the board shows and the integration branch's checks. Never filters the reply server-side, and no path returns an empty list for a read that did not succeed. */
export async function fetchBoardPulls(ctx: GitHubReadContext, params: FetchBoardPullsParams): Promise<BoardPullsFetch> {
  const github = ctx.githubHttp
  const { repo, vocabulary, integration, tracked } = params

  const sweep = await sweepSurface(github, repo, { alias: 'pullRequests', connection: vocabulary.labels.length > 0, build: (page) => buildPullSweepQuery(vocabulary, page, integration, params.openHeads) })
  if (!sweep.ok) return sweep

  // A missing branch or an errored alias is `null` (unreadable), never an empty record, and never fails the board.
  const errored = (sweep.first.errors ?? []).some((error) => error.path?.[1] === 'integrationHistory')
  const integrationChecks = errored ? null : toIntegrationChecks(sweep.first.repository.integrationHistory)
  const deleteErrored = (sweep.first.errors ?? []).some((error) => error.path?.[1] === 'deleteBranchOnMerge')
  const deleteBranchOnMerge = deleteErrored || typeof sweep.first.repository.deleteBranchOnMerge !== 'boolean' ? null : sweep.first.repository.deleteBranchOnMerge

  let swept: readonly PipelineItem[] = mapPipelineItems(sweep.nodes, 'pull-request', vocabulary, `${repo.owner}/${repo.name}`)
  let read: readonly PipelineItem[] = []
  let closed: readonly number[] = []
  let merged: readonly number[] = []
  let closedPulls: readonly ClosedPull[] = []
  let rateLimit = sweep.rateLimit
  if (tracked !== null) {
    const selected = selectTracked(swept, tracked)
    const byNumber = await readTrackedChunks(github, repo, vocabulary, 'pull-request', selected.missing, rateLimit, buildTrackedPullsQuery)
    if (!byNumber.ok) return byNumber
    swept = selected.kept
    read = byNumber.items
    closed = byNumber.closed
    merged = byNumber.merged
    closedPulls = byNumber.closedPulls
    rateLimit = byNumber.rateLimit
  }

  const detailed = await readDetailChunks(github, repo, rateLimit, {
    kind: 'pull-request',
    items: [...swept, ...read],
    perField: new Set(['baseRef']),
    build: (chunk) => buildPullDetailsQuery(chunk.map((item) => ({ number: item.number, rollup: item.matchedKeys.includes('approved') || item.matchedKeys.includes('reviewing'), head: item.headRefName }))),
  })
  if (!detailed.ok) return detailed

  const applied = applyItemDetails([...swept, ...read], detailed.details)
  return {
    ok: true,
    swept: applied.slice(0, swept.length),
    read: applied.slice(swept.length),
    closed,
    merged,
    closedPulls,
    unavailable: sweep.unavailable,
    truncated: sweep.truncated,
    rateLimit: detailed.rateLimit,
    integrationChecks,
    deleteBranchOnMerge,
    openHeads: readOpenHeads(sweep.first, params.openHeads),
  }
}
