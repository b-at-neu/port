// Pure: reads the verdict a `## Code Review` body names, for the tick and for the override menu.
import { CODE_REVIEW_PREFIX } from '@/utils/pipeline/gates'
import type { ReviewNode } from '@/types/github'
import type { ReconciledItem } from '@/types/state'

const VERDICT_SEPARATOR = ' · '

export function newestCodeReview(reviews: readonly ReviewNode[] | null): ReviewNode | null {
  const codeReviews = (reviews ?? []).filter((r) => r.body.startsWith(CODE_REVIEW_PREFIX))
  if (codeReviews.length === 0) return null
  return codeReviews.reduce((a, b) => (a.submittedAt > b.submittedAt ? a : b))
}

/** The verdict a `## Code Review — Cycle <n> · <verdict>` title names, or `null` for any other shape. */
export function verdictOf(review: ReviewNode): string | null {
  const title = review.body.split('\n')[0] ?? ''
  const at = title.lastIndexOf(VERDICT_SEPARATOR)
  return at === -1 ? null : title.slice(at + VERDICT_SEPARATOR.length).trim()
}

/** The newest `## Code Review` on the current head when it approved — the verdict a held review adopts instead of escalating. */
export function heldVerdictOf(item: Pick<ReconciledItem, 'reviews' | 'headRefOid'>): 'approved' | null {
  const newest = newestCodeReview(item.reviews)
  if (newest === null || item.headRefOid === null || newest.commitOid !== item.headRefOid) return null
  return verdictOf(newest) === 'approved' ? 'approved' : null
}
