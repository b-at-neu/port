import { describe, expect, it } from 'vitest'
import { finishedCount, reportFailures, reportWarnings, worktreeRows } from '@/renderer/pages/settings/worktrees/rows'
import type { RepoReport } from '@/renderer/pages/settings/worktrees/rows'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { InspectedWorktree, WorktreesReport } from '@/types/reclaimer'
import type { RepoId } from '@/utils/repos'

const A = 'repo-a' as RepoId
const B = 'repo-b' as RepoId

function worktree(issue: number | null, overrides: Partial<InspectedWorktree> = {}): InspectedWorktree {
  return {
    path: `/w/impl-${String(issue)}`,
    pathBasename: `impl-${String(issue)}`,
    branch: `${String(issue)}-branch`,
    head: null,
    state: 'done',
    reason: '',
    issue,
    itemState: 'MERGED',
    rung: null,
    locked: false,
    lockReason: null,
    dirtyFiles: 0,
    reclaimable: true,
    otherwiseReclaimable: true,
    prunable: false,
    producer: null,
    ...overrides,
  }
}

function report(worktrees: readonly InspectedWorktree[], orphanDirs: readonly string[] = []): Extract<WorktreesReport, { ok: true }> {
  return { ok: true, mainRoot: '/w', integrationRef: 'dev', worktrees, orphanDirs, registered: worktrees.length, byState: {}, githubResolution: 'resolved', porcelainJoin: 'joined', readAt: '' }
}

function session(repoId: RepoId, path: string, phase: HostedSessionSnapshot['phase'], startedAt: string): HostedSessionSnapshot {
  return { repoId, phase, startedAt, title: 't', workspace: { folder: path, root: '/w', worktree: { path, branch: 'other' }, base: null } } as unknown as HostedSessionSnapshot
}

const titles = new Map([[`${A}#36`, 'Paginate']])
const rowFor = (reports: readonly RepoReport[], sessions: readonly HostedSessionSnapshot[] = [], blockers: ReadonlySet<string> = new Set()) => worktreeRows(reports, sessions, titles, blockers)

describe('worktreeRows status', () => {
  it.each([
    { name: 'open', itemState: 'OPEN' as const, issue: 41, expected: 'open' },
    { name: 'merged', itemState: 'MERGED' as const, issue: 36, expected: 'merged' },
    { name: 'closed', itemState: 'CLOSED' as const, issue: 51, expected: 'closed' },
    { name: 'an unresolved ticket', itemState: null, issue: 52, expected: 'unknown' },
    { name: 'no ticket', itemState: null, issue: null, expected: 'none' },
  ])('reads $name', ({ itemState, issue, expected }) => {
    const rows = rowFor([{ repoId: A, repoName: 'acme/a', report: report([worktree(issue, { itemState })]) }])
    expect(rows[0]?.status).toBe(expected)
  })

  it('takes the title from the board and shows none without one', () => {
    const rows = rowFor([{ repoId: A, repoName: 'acme/a', report: report([worktree(36), worktree(37)]) }])
    expect(rows.map((row) => row.title)).toEqual(['Paginate', null])
  })
})

describe('worktreeRows sessions and removal', () => {
  const reports: readonly RepoReport[] = [{ repoId: A, repoName: 'acme/a', report: report([worktree(36)]) }]

  it.each([
    { name: 'no session', sessions: [], live: false, leftover: true, removal: 'reclaim' },
    { name: 'a running session', sessions: [session(A, '/w/impl-36', 'streaming', '2026-01-02')], live: true, leftover: false, removal: 'none' },
    { name: 'an ended session', sessions: [session(A, '/w/impl-36', 'ended', '2026-01-02')], live: false, leftover: true, removal: 'reclaim' },
    { name: 'a running session in another repository', sessions: [session(B, '/w/impl-36', 'streaming', '2026-01-02')], live: false, leftover: true, removal: 'reclaim' },
  ])('with $name', ({ sessions, live, leftover, removal }) => {
    const row = rowFor(reports, sessions)[0]
    expect([row?.live, row?.leftover, row?.removal.kind]).toEqual([live, leftover, removal])
  })

  it.each([
    { name: 'no session', sessions: [], blocking: true, removal: 'discard-leftover' },
    { name: 'a running session', sessions: [session(A, '/w/impl-36', 'streaming', '2026-01-02')], blocking: false, removal: 'none' },
  ])('offers a discard for a blocking worktree with $name', ({ sessions, blocking, removal }) => {
    const row = rowFor(reports, sessions, new Set(['/w/impl-36']))[0]
    expect([row?.blocking, row?.removal.kind]).toEqual([blocking, removal])
  })

  it('reports the newest session of any phase as the last one', () => {
    const row = rowFor(reports, [session(A, '/w/impl-36', 'ended', '2026-01-01'), session(A, '/w/impl-36', 'ended', '2026-01-03')])[0]
    expect(row?.lastSession?.startedAt).toBe('2026-01-03')
  })

  it.each([
    { name: 'a locked finished worktree', overrides: { state: 'locked' as const, reclaimable: false, locked: true }, expected: 'forced' },
    { name: 'a dirty finished worktree', overrides: { state: 'dirty' as const, reclaimable: false, dirtyFiles: 2 }, expected: 'forced' },
    { name: 'an active worktree', overrides: { state: 'active' as const, reclaimable: false, otherwiseReclaimable: false, itemState: 'OPEN' as const }, expected: 'none' },
    { name: 'an unresolved worktree', overrides: { state: 'unresolved' as const, reclaimable: false, otherwiseReclaimable: false, itemState: null }, expected: 'none' },
  ])('offers $expected for $name', ({ overrides, expected }) => {
    const row = rowFor([{ repoId: A, repoName: 'acme/a', report: report([worktree(36, overrides)]) }])[0]
    expect(row?.removal.kind).toBe(expected)
  })
})

describe('worktreeRows ordering', () => {
  it('lists leftovers first, then by repository and ticket, with untracked folders as purge rows', () => {
    const rows = rowFor([
      { repoId: B, repoName: 'acme/b', report: report([worktree(5, { itemState: 'MERGED' })]) },
      { repoId: A, repoName: 'acme/a', report: report([worktree(9, { itemState: 'OPEN', state: 'active', reclaimable: false }), worktree(3, { itemState: 'MERGED' })], ['/w/stale']) },
    ])
    expect(rows.map((row) => `${row.repoName}:${row.number ?? row.name}`)).toEqual(['acme/a:3', 'acme/b:5', 'acme/a:9', 'acme/a:stale'])
    expect(rows.at(-1)?.removal.kind).toBe('purge')
  })

  it('skips a repository whose report failed or has not arrived', () => {
    const failed: WorktreesReport = { ok: false, readAt: '', kind: 'not-a-repository', message: '' }
    expect(rowFor([{ repoId: A, repoName: 'acme/a', report: failed }, { repoId: B, repoName: 'acme/b', report: undefined }])).toEqual([])
  })
})

describe('report diagnostics', () => {
  it('collects failures and warnings per repository', () => {
    const failed: WorktreesReport = { ok: false, readAt: '', kind: 'not-a-repository', message: '' }
    const degraded: WorktreesReport = { ...report([]), githubResolution: 'unavailable', porcelainJoin: 'unavailable' }
    const reports: readonly RepoReport[] = [
      { repoId: A, repoName: 'acme/a', report: failed },
      { repoId: B, repoName: 'acme/b', report: degraded },
    ]
    expect(reportFailures(reports).map((entry) => entry.repoName)).toEqual(['acme/a'])
    expect(reportWarnings(reports).map((entry) => `${entry.repoName}:${entry.kind}`)).toEqual(['acme/b:github', 'acme/b:porcelain'])
  })

  it('counts only finished worktrees nothing is using', () => {
    const rows = rowFor([{ repoId: A, repoName: 'acme/a', report: report([worktree(36), worktree(37)]) }], [session(A, '/w/impl-37', 'streaming', '2026-01-02')])
    expect(finishedCount(rows)).toBe(1)
  })
})
