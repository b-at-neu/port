// Pure: correlates a worktree to its pull request through a four-rung ladder.
import type { CorrelationRung, WorktreeCorrelation } from '@/types/local'
import { keyPattern, patternFlags, tokenPattern } from '@/utils/tickets/key'

export interface CorrelationInput {
  readonly upstreamMergeRef: string | null
  readonly branch: string | null
  readonly dirBasename: string | null
  readonly headSubject: string | null
}

/** `#0` is never a real issue/pull-request number in this pipeline, so it is
 *  excluded at every rung rather than accepted as a correlation. */
function positiveMatch(pattern: RegExp, value: string | null): number | null {
  const match = pattern.exec(value ?? '')
  if (!match) return null
  const number = Number(match[1])
  return number > 0 ? number : null
}

/** First hit wins. Deliberately redundant: a detached worktree falls through to the head-subject rung. */
export function correlate(input: CorrelationInput, prefix: string): WorktreeCorrelation | null {
  const flags = patternFlags(prefix)
  const token = tokenPattern(prefix)
  const upstream = positiveMatch(new RegExp(`^refs/heads/${token}-`, flags), input.upstreamMergeRef)
  if (upstream !== null) return { number: upstream, rung: 'upstream-branch' as CorrelationRung }

  const branch = positiveMatch(new RegExp(`^${token}-`, flags), input.branch)
  if (branch !== null) return { number: branch, rung: 'branch-name' as CorrelationRung }

  const dir = positiveMatch(new RegExp(`^impl-${token}$`, flags), input.dirBasename)
  if (dir !== null) return { number: dir, rung: 'directory-basename' as CorrelationRung }

  const subject = positiveMatch(new RegExp(`^${keyPattern(prefix)}\\b`, flags), input.headSubject)
  if (subject !== null) return { number: subject, rung: 'head-subject' as CorrelationRung }

  return null
}
