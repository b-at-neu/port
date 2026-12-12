// Runs zeroDiffGate/effectiveCycleCap/etc over the case table. The table's review shape nests commit.oid, so toReviewNode adapts it.
import { describe, expect, it } from 'vitest'
import { approvedReverify, capRefreshes, codeReviewCount, effectiveCycleCap, lastCycleAt, mergeabilityRoute, refreshDecision, refreshWins, reviewDispatchFacts, zeroDiffGate } from '@/utils/pipeline/gates'
import type { ReviewNode } from '@/utils/pipeline/gates'
import { zeroDiffChecksOf } from '@/utils/pipeline/checks'
import type { CheckContext, Disposition } from '@/utils/pipeline/checks'
import cases from './cases/gates.cases.json'

interface RawReview {
  readonly body: string
  readonly submittedAt?: string
  readonly commit?: { readonly oid: string }
}

function toReviewNode(raw: RawReview): ReviewNode {
  return { body: raw.body, submittedAt: raw.submittedAt, commitOid: raw.commit?.oid ?? null }
}

interface ZeroDiffCase {
  readonly function: 'zeroDiffGate'
  readonly name: string
  readonly input: {
    readonly reviews: readonly RawReview[]
    readonly comments: readonly { readonly body: string; readonly createdAt: string }[]
    readonly headRefOid: string
    readonly escalatedAt?: readonly string[]
    readonly checks?: { readonly contexts: readonly CheckContext[] | null; readonly dispositions: Readonly<Record<string, Disposition>>; readonly now: string | null }
  }
  readonly expected: { readonly action: string }
}

interface CycleCapCase {
  readonly function: 'effectiveCycleCap'
  readonly name: string
  readonly input: { readonly count: number; readonly cap: number; readonly comments: readonly { readonly body: string; readonly createdAt: string }[]; readonly since: string }
  readonly expected: number
}

interface MergeabilityRouteCase {
  readonly function: 'mergeabilityRoute'
  readonly name: string
  readonly input: readonly [string, number]
  readonly expected: { readonly action: string; readonly unknownStreak: number }
}

interface RefreshWinsCase {
  readonly function: 'refreshWins'
  readonly name: string
  readonly input: { readonly number: number; readonly refreshBranch: readonly number[]; readonly refreshing: readonly number[] }
  readonly expected: { readonly action: string; readonly label?: string }
}

interface RefreshDecisionCase {
  readonly function: 'refreshDecision'
  readonly name: string
  readonly input: readonly [{ readonly sha: string; readonly count: number; readonly landed?: { readonly head: string; readonly atMs: number } } | null, string, number?]
  readonly expected: { readonly action: string; readonly reason?: string; readonly count?: number }
}

interface CapRefreshesCase {
  readonly function: 'capRefreshes'
  readonly name: string
  readonly input: readonly [readonly { readonly number: number }[], number]
  readonly expected: { readonly toRefreshNumbers: readonly number[]; readonly deferredNumbers: readonly number[] }
}

interface ApprovedReverifyCase {
  readonly function: 'approvedReverify'
  readonly name: string
  readonly input: {
    readonly verdict: { readonly pending: boolean; readonly red: readonly { readonly name: string | null; readonly conclusion: string | null }[]; readonly green: readonly (string | null)[] }
    readonly mergeable: string
  }
  readonly expected: { readonly action: string }
}

interface ReviewDispatchFactsCase {
  readonly function: 'reviewDispatchFacts'
  readonly name: string
  readonly input: { readonly priorReviews: number; readonly author: string | null; readonly viewer: string }
  readonly expected: { readonly cycle: number; readonly selfAuthored: boolean }
}

type Case =
  | ZeroDiffCase
  | CycleCapCase
  | ReviewDispatchFactsCase
  | MergeabilityRouteCase
  | RefreshWinsCase
  | RefreshDecisionCase
  | CapRefreshesCase
  | ApprovedReverifyCase
  | { readonly function: string; readonly name: string }

const PORTED_FUNCTIONS = new Set(['zeroDiffGate', 'effectiveCycleCap', 'reviewDispatchFacts', 'mergeabilityRoute', 'refreshWins', 'refreshDecision', 'capRefreshes', 'approvedReverify'])
const table = (cases.cases as readonly Case[]).filter(
  (c): c is ZeroDiffCase | CycleCapCase | ReviewDispatchFactsCase | MergeabilityRouteCase | RefreshWinsCase | RefreshDecisionCase | CapRefreshesCase | ApprovedReverifyCase =>
    PORTED_FUNCTIONS.has(c.function),
)

describe('gates — shared case table', () => {
  it('the table covers all eight ported functions', () => {
    for (const fn of PORTED_FUNCTIONS) expect(table.some((c) => c.function === fn)).toBe(true)
  })

  for (const row of table) {
    it(`${row.function} — ${row.name}`, () => {
      if (row.function === 'zeroDiffGate') {
        const { reviews, comments, headRefOid, escalatedAt, checks: raw } = row.input
        const checks = raw === undefined ? undefined : zeroDiffChecksOf(raw.contexts, raw.dispositions, raw.now)
        expect(zeroDiffGate({ reviews: reviews.map(toReviewNode), comments, headRefOid, checks, escalatedAt })).toEqual(row.expected)
        return
      }
      if (row.function === 'effectiveCycleCap') {
        expect(effectiveCycleCap(row.input)).toBe(row.expected)
        return
      }
      if (row.function === 'reviewDispatchFacts') {
        expect(reviewDispatchFacts(row.input)).toEqual(row.expected)
        return
      }
      if (row.function === 'mergeabilityRoute') {
        const [mergeable, priorUnknownStreak] = row.input
        expect(mergeabilityRoute(mergeable, priorUnknownStreak)).toEqual(row.expected)
        return
      }
      if (row.function === 'refreshWins') {
        expect(refreshWins(row.input)).toEqual(row.expected)
        return
      }
      if (row.function === 'refreshDecision') {
        const [memoEntry, currentSha, nowMs] = row.input
        expect(refreshDecision(memoEntry ?? undefined, currentSha, nowMs)).toEqual(row.expected)
        return
      }
      if (row.function === 'capRefreshes') {
        const [candidates, max] = row.input
        const result = capRefreshes(candidates, max)
        expect({ toRefreshNumbers: result.toRefresh.map((c) => c.number), deferredNumbers: result.deferred.map((c) => c.number) }).toEqual(row.expected)
        return
      }
      expect(approvedReverify(row.input)).toEqual(row.expected)
    })
  }
})

describe('codeReviewCount', () => {
  it('counts reviews whose body starts with the literal ## Code Review prefix', () => {
    const reviews: ReviewNode[] = [
      { body: '## Code Review — Cycle 1 · needs revision' },
      { body: '## Code Review — Cycle 2 · approved' },
      { body: 'an unrelated comment that is not a review' },
    ]
    expect(codeReviewCount(reviews)).toBe(2)
  })

  it('is 0 for undefined — never throws on a missing connection', () => {
    expect(codeReviewCount(undefined)).toBe(0)
  })

  it('skips a verdictless "blocked — checks pending" review', () => {
    const reviews: ReviewNode[] = [{ body: '## Code Review — Cycle 5 · approved' }, { body: '## Code Review — Cycle 6 · blocked — checks pending\n\nbody' }]
    expect(codeReviewCount(reviews)).toBe(1)
  })
})

describe('lastCycleAt', () => {
  it('prefers a verdict hand-back newer than the newest visible review', () => {
    const reviews: ReviewNode[] = [{ body: '## Code Review — Cycle 1 · needs revision', submittedAt: '2026-01-01T00:00:00Z' }]
    const history = [{ at: '2026-01-02T00:00:00Z', action: 'stage-handback-needs-revision' }]
    expect(lastCycleAt({ reviews, history })).toBe('2026-01-02T00:00:00Z')
  })

  it('ignores a checks-pending review and non-cycle history rows', () => {
    const reviews: ReviewNode[] = [{ body: '## Code Review — Cycle 1 · blocked — checks pending', submittedAt: '2026-01-03T00:00:00Z' }]
    expect(lastCycleAt({ reviews, history: [{ at: '2026-01-04T00:00:00Z', action: 'stage-handback-checks-pending' }] })).toBe('')
  })
})
