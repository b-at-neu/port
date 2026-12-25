// Needs you's grouped list: one group per kind, ordered by each group's newest item.
import type { NeedsYouGroupKey, NeedsYouItem } from '@/types/board'
import { GROUP_NAMES } from '@/renderer/pages/needs-you/copy'

// Exhaustive over every kind: a new kind is a compile error, never an ungrouped row.
const GROUP_OF: Readonly<Record<NeedsYouItem['kind'], NeedsYouGroupKey>> = {
  'stuck-ticket': 'stuck',
  'stuck-repo': 'stuck',
  'plan-review': 'plan-review',
  'ready-to-merge': 'ready-to-merge',
  'needs-human': 'needs-human',
  blocked: 'blocked',
  'stage-question': 'questions',
  'flow-waiting': 'questions',
  'stage-approval': 'approvals',
  'session-permission': 'permissions',
  'stage-interrupted': 'interrupted',
  'worktree-leftover': 'leftover',
  'usage-limit': 'usage-limit',
  held: 'held',
  stalled: 'stalled',
  budget: 'budget',
  'half-labelled': 'half-labelled',
  'dispatch-failed': 'launch-failed',
  'stack-unlinked': 'stack-unlinked',
}

export interface NeedsYouGroup {
  readonly key: NeedsYouGroupKey
  readonly name: string
  readonly items: readonly NeedsYouItem[]
}

/** `groupNeedsYou(items)` — `items` arrive newest first, so each group's position is its newest item's and rows keep their order. */
export function groupNeedsYou(items: readonly NeedsYouItem[]): readonly NeedsYouGroup[] {
  const byKey = new Map<NeedsYouGroupKey, NeedsYouItem[]>()
  for (const item of items) {
    const key = GROUP_OF[item.kind]
    const members = byKey.get(key)
    if (members === undefined) byKey.set(key, [item])
    else members.push(item)
  }
  const groups = [...byKey].map(([key, members]) => ({ key, name: GROUP_NAMES[key], items: members }))
  // Stuck is pinned first (highest urgency); leftover worktrees are a note pinned last.
  const middle = groups.filter((group) => group.key !== 'stuck' && group.key !== 'leftover')
  return [...groups.filter((group) => group.key === 'stuck'), ...middle, ...groups.filter((group) => group.key === 'leftover')]
}
