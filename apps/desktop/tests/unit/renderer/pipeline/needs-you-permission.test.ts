import { describe, expect, it } from 'vitest'
import { belongsToRepo, needsYouItems } from '@/renderer/pipeline/needs-you'
import { diffNeedsYou } from '@/renderer/pages/needs-you/notify-model'
import type { PendingPermission } from '@/types/hosting'
import type { RepoId } from '@/utils/repos'
import { boardSnapshot, repositoryState } from '../../../support/board-snapshot'
import { sessionSnapshot, stageSession } from '../../../support/session-snapshot'

const NOW = new Date('2026-01-01T00:00:00Z')
const REPO = 'repo-a' as RepoId

function permission(id: string, requestedAt: string, overrides: Partial<PendingPermission> = {}): PendingPermission {
  return { permissionId: id, toolName: 'Bash', input: { command: 'ls' }, title: null, displayName: null, description: null, decisionReason: null, blockedPath: null, protectedPath: null, agentReason: null, agentId: null, requestedAt, sessionGrant: null, interaction: null, ...overrides }
}

function permissionItems(sessions: Parameters<typeof needsYouItems>[2]) {
  return needsYouItems(boardSnapshot([repositoryState([])]), NOW, sessions).filter((item) => item.kind === 'session-permission')
}

describe('needsYouItems — session permissions', () => {
  it('yields one row per session for its oldest plain permission, with the waiting count', () => {
    const session = sessionSnapshot({ pendingPermissions: [permission('late', '2026-01-01T00:05:00Z'), permission('early', '2026-01-01T00:01:00Z')] })
    expect(permissionItems([session])).toMatchObject([{ permissionId: 'early', waiting: 2, sessionKey: 'hosted-1' }])
  })

  it('ignores interactions when picking and counting', () => {
    const session = sessionSnapshot({ pendingPermissions: [permission('ask', '2026-01-01T00:00:00Z', { interaction: { kind: 'plan', plan: 'p' } }), permission('perm', '2026-01-01T00:01:00Z')] })
    expect(permissionItems([session])).toMatchObject([{ permissionId: 'perm', waiting: 1 }])
  })

  it('uses the worktree root when the session has one', () => {
    const session = sessionSnapshot({ workspace: { folder: '/repo', root: '/repo', worktree: { path: '/repo/.wt/x' }, base: null } as never, pendingPermissions: [permission('p', '2026-01-01T00:00:00Z')] })
    expect(permissionItems([session])).toMatchObject([{ root: '/repo/.wt/x' }])
  })

  it.each([
    ['an ended session', { phase: 'ended' as const }],
    ['a closing session', { phase: 'closing' as const }],
  ])('yields nothing for %s', (_name, overrides) => {
    expect(permissionItems([sessionSnapshot({ ...overrides, pendingPermissions: [permission('p', '2026-01-01T00:00:00Z')] })])).toEqual([])
  })

  it('leaves a stage session to its stage-approval row', () => {
    const protectedPermission = permission('p', '2026-01-01T00:00:00Z', { protectedPath: 'CLAUDE.md' })
    const session = stageSession({ repoId: REPO, stage: { agent: 'impl', number: 1, kind: 'issue' } as never, pendingPermissions: [protectedPermission] })
    const items = needsYouItems(boardSnapshot([repositoryState([])]), NOW, [session])
    expect(items.map((item) => item.kind)).toEqual(['stage-approval'])
  })

  it('shows a repo-less session in every repository and a repo session only in its own', () => {
    const [folder] = permissionItems([sessionSnapshot({ repoId: null, pendingPermissions: [permission('p', '2026-01-01T00:00:00Z')] })])
    const [scoped] = permissionItems([sessionSnapshot({ pendingPermissions: [permission('p', '2026-01-01T00:00:00Z')] })])
    expect([folder, scoped].map((item) => (item === undefined ? null : [belongsToRepo(item, REPO), belongsToRepo(item, 'repo-b' as RepoId)]))).toEqual([
      [true, true],
      [true, false],
    ])
  })

  it('is never reported as fresh, even when it is new', () => {
    const items = permissionItems([sessionSnapshot({ pendingPermissions: [permission('p', '2026-01-01T00:00:00Z')] })])
    expect(diffNeedsYou({}, items, new Set([REPO])).fresh).toEqual([])
  })
})

function stagePermission(toolName: string, input: Record<string, unknown>): PendingPermission {
  return { permissionId: 'p1', toolName, input, requestedAt: '2026-01-01T00:00:00Z', protectedPath: 'CLAUDE.md', agentReason: 'Because the plan says so.', interaction: null } as unknown as PendingPermission
}

function approvals(pending: PendingPermission) {
  const session = stageSession({ repoId: REPO, stage: { agent: 'impl', number: 50, kind: 'issue' }, pendingPermissions: [pending] })
  return needsYouItems(boardSnapshot([repositoryState([])]), NOW, [session]).filter((item) => item.kind === 'stage-approval')
}

describe('needsYouItems — stage approvals', () => {
  it('carries the agent reason and the edit counts', () => {
    expect(approvals(stagePermission('Edit', { old_string: 'a', new_string: 'a\nb' }))).toMatchObject([{ agentReason: 'Because the plan says so.', counts: { additions: 2, deletions: 1 } }])
  })

  it('has no counts for a notebook edit', () => {
    expect(approvals(stagePermission('NotebookEdit', { notebook_path: 'n.ipynb' }))).toMatchObject([{ counts: null }])
  })
})
