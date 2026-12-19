// A live implementation session inside the worktrees fixture's `impl-41` worktree, so the Worktrees view shows a live row.
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'

const IMPL_41_WORKTREE = { path: '/home/you/src/widgets/.claude/worktrees/impl-41', branch: '41-csv-export' }

export function worktreeSessionSnapshot(base: HostedSessionSnapshot, now: Date): HostedSessionSnapshot {
  return {
    ...base,
    sessionKey: 'fixture-stage-impl-41' as SessionKey,
    claudeSessionId: 'fixture-session-impl-41',
    workspace: { ...base.workspace, folder: IMPL_41_WORKTREE.path, worktree: IMPL_41_WORKTREE },
    startedAt: new Date(now.getTime() - 9 * 60_000).toISOString(),
    title: '#41 export the audit log as CSV',
    usage: null,
    pendingPermissions: [],
    stage: { agent: 'impl', number: 41, kind: 'issue' },
    operatorJoinedAt: null,
  }
}
