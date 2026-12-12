import type { SearchResult } from '@/types/search'
import type { AgentRecord, SessionRecord, SessionScan } from '@/types/sessions'
import { WIDGETS_ID } from './repos'

const MINUTE = 60_000

export function fixtureSessionsScan(now: Date): Extract<SessionScan, { readonly ok: true }> {
  const t = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * MINUTE).toISOString()
  const sessions: readonly SessionRecord[] = [
    {
      sessionId: 'fixture-history-1',
      repoId: WIDGETS_ID,
      cwd: '/home/you/src/widgets',
      worktreePath: null,
      role: 'implement',
      roleEvidence: 'first-prompt',
      itemNumber: 305,
      customTitle: null,
      summary: 'Added the Worktrees tab to the Repositories screen.',
      firstPrompt: 'Build the Worktrees tab.',
      gitBranch: '305-worktrees-tab',
      lastActivityAt: t(90),
      idleMs: 90 * MINUTE,
      activity: 'dormant',
      agentIds: ['fixture-agent-1'],
    },
    {
      sessionId: 'fixture-history-2',
      repoId: WIDGETS_ID,
      cwd: '/home/you/src/widgets',
      worktreePath: null,
      role: 'other',
      roleEvidence: null,
      itemNumber: null,
      customTitle: null,
      summary: 'Investigated a flaky screenshot capture.',
      firstPrompt: 'Why is the history screenshot flaky?',
      gitBranch: null,
      lastActivityAt: t(120),
      idleMs: 120 * MINUTE,
      activity: 'dormant',
      agentIds: [],
    },
    {
      sessionId: 'fixture-history-3',
      repoId: WIDGETS_ID,
      cwd: '/home/you/src/widgets',
      worktreePath: null,
      role: 'other',
      roleEvidence: null,
      itemNumber: null,
      customTitle: null,
      summary: 'Renamed a leftover fixture constant.',
      firstPrompt: 'Rename FIXTURE_OLD to FIXTURE_NEW.',
      gitBranch: null,
      lastActivityAt: t(150),
      idleMs: 150 * MINUTE,
      activity: 'dormant',
      agentIds: [],
    },
  ]
  const agents: readonly AgentRecord[] = [
    {
      sessionId: 'fixture-history-1',
      repoId: WIDGETS_ID,
      agentId: 'fixture-agent-1',
      agentType: 'port:impl-agent',
      stage: 'impl-agent',
      model: 'sonnet',
      description: 'implements #305',
      itemNumber: 305,
      worktreePath: '/home/you/src/widgets/.claude/worktrees/impl-305',
      worktreeBranch: '305-worktrees-tab',
      spawnDepth: 1,
      lastActivityAt: t(90),
      idleMs: 90 * MINUTE,
      activity: 'dormant',
    },
  ]
  return { ok: true, sessions, agents, unattributed: 0, unresolved: [], unreadable: [], scannedProjects: 1, scanMs: 4, scannedAt: now.toISOString() }
}

export function fixtureSearchResult(now: Date): Extract<SearchResult, { readonly ok: true }> {
  void now
  return {
    ok: true,
    groups: [
      {
        sessionId: 'fixture-history-1',
        agentId: 'fixture-agent-1',
        repoId: WIDGETS_ID,
        label: 'implements #305',
        itemNumber: 305,
        idleMs: 90 * MINUTE,
        hitCount: 1,
        hits: [{ entryIndex: 0, kind: 'tool-call', toolName: 'Edit', field: 'headline', timestamp: new Date(now.getTime() - 90 * MINUTE).toISOString(), snippet: { text: 'Added the Worktrees tab component', matchStart: 10, matchLength: 9 } }],
      },
    ],
    inScope: 4,
    skippedByIndex: 2,
    read: 2,
    unreached: 0,
    complete: true,
    hitsTruncated: false,
    indexPersisted: true,
    tookMs: 12,
  }
}
