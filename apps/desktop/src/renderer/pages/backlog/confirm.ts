// Which reasons make Work on ask first — pure, so the dialog and the row tag read one rule.
import type { BacklogBlockedState, BacklogRowView, WorkOnReasons } from '@/types/backlog'

// An unreadable blocker read counts as not blocked: the claim preflight re-reads and reports it.
export function blockedStateOf(row: Pick<BacklogRowView, 'blockers'>): BacklogBlockedState {
  const { blockers } = row
  if (!blockers.ok) return null
  const truncation = blockers.total > blockers.shown ? { shown: blockers.shown, total: blockers.total } : null
  if (blockers.open.length > 0) return { kind: 'blocked', blockers: blockers.open, truncation }
  return truncation === null ? null : { kind: 'unknown', ...truncation }
}

export function workOnReasons(row: BacklogRowView): WorkOnReasons | null {
  const state = blockedStateOf(row)
  if (state === null) return null
  if (state.kind === 'unknown') return { blockers: [], truncation: { shown: state.shown, total: state.total } }
  return { blockers: state.blockers, truncation: state.truncation }
}
