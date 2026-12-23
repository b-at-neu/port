// The board read: the issue half (through the tracker) and the pull-request half run in parallel,
// then merge back into one `PipelineFetch` in the order a single read produced.
import { fetchBoardPulls } from '@/main/github/pipeline'
import { mergeRateLimit } from '@/main/github/sweep'
import type { BoardReadContext } from '@/main/pipeline/context'
import type { BoardPullsFetch, GitHubRepoRef, PipelineFetch, PipelineItem, QueriedLabel } from '@/types/github'
import type { TrackedRef } from '@/types/pipeline-state'
import type { BoardIssuesFetch } from '@/types/tracker'
import type { DisplayVocabulary } from '@/utils/labels/display'
import { verifyVocabulary } from '@/utils/labels/vocabulary'
import { refKey } from '@/utils/pipeline/item-ref'

interface ReadBoardParams {
  readonly repo: GitHubRepoRef
  readonly vocabulary: DisplayVocabulary
  readonly integration: string
  /** The store's items: non-null makes them, not the swept labels, the set of items read. `null` is the label path. */
  readonly tracked?: readonly TrackedRef[] | null
  /** Read the open pull request heads too: a Linear repository derives its tickets' closers from them. */
  readonly openHeads: boolean
  /** The issue half when the caller already read it; absent reads it through the tracker. */
  readonly issues?: BoardIssuesFetch
}

interface MergeBoardParams {
  readonly issues: BoardIssuesFetch
  readonly pulls: BoardPullsFetch
  readonly tracked: readonly TrackedRef[] | null
  readonly vocabulary: DisplayVocabulary
  readonly fetchedAt: string
}

function queriedLabelsOf(vocabulary: DisplayVocabulary): readonly QueriedLabel[] {
  return vocabulary.labels.map((label) => ({ key: label.key, name: label.name, source: label.source }))
}

/** The by-number reads of both halves in tracked-ref order, which is the order a single read produced. */
function byRefOrder(tracked: readonly TrackedRef[] | null, read: readonly PipelineItem[]): readonly PipelineItem[] {
  if (tracked === null) return read
  const position = new Map(tracked.map((ref, idx) => [refKey(ref), idx]))
  const at = (item: PipelineItem): number => position.get(refKey(item)) ?? 0
  return [...read].sort((a, b) => at(a) - at(b))
}

/** Fails closed: a half that failed is the whole board failing, never a partial board, so the cache keeps the last good fetch. */
export function mergeBoard(params: MergeBoardParams): PipelineFetch {
  const { issues, pulls, tracked, vocabulary, fetchedAt } = params
  if (!issues.ok) return { ok: false, kind: issues.kind, message: issues.message, fetchedAt }
  if (!pulls.ok) return { ok: false, kind: pulls.kind, message: pulls.message, fetchedAt }

  return {
    ok: true,
    items: [...issues.swept, ...pulls.swept, ...byRefOrder(tracked, [...issues.read, ...pulls.read])],
    closed: (tracked ?? []).filter((ref) => (ref.kind === 'issue' ? issues.closed : pulls.closed).includes(ref.number)),
    merged: pulls.merged,
    closedPulls: pulls.closedPulls,
    queried: queriedLabelsOf(vocabulary),
    vocabulary: verifyVocabulary(vocabulary, issues.repoLabels),
    unavailable: [...issues.unavailable, ...pulls.unavailable],
    truncated: [...issues.truncated, ...pulls.truncated],
    rateLimit: mergeRateLimit(issues.rateLimit, pulls.rateLimit),
    viewer: issues.viewer,
    writer: issues.writer,
    integrationChecks: pulls.integrationChecks,
    deleteBranchOnMerge: pulls.deleteBranchOnMerge,
    openHeads: pulls.openHeads,
    fetchedAt,
  }
}

/** Every pipeline item, the repository's real label list, and the rate-limit cost together. */
export async function readBoard(ctx: BoardReadContext, params: ReadBoardParams): Promise<PipelineFetch> {
  const fetchedAt = ctx.clock.now().toISOString()
  const tracked = params.tracked ?? null
  const [issues, pulls] = await Promise.all([
    params.issues ?? ctx.tracker.readBoardIssues({ repo: params.repo, vocabulary: params.vocabulary, tracked: tracked?.filter((ref) => ref.kind === 'issue') ?? null }),
    fetchBoardPulls(ctx, { repo: params.repo, vocabulary: params.vocabulary, integration: params.integration, tracked: tracked?.filter((ref) => ref.kind === 'pull-request') ?? null, openHeads: params.openHeads }),
  ])
  return mergeBoard({ issues, pulls, tracked, vocabulary: params.vocabulary, fetchedAt })
}
