import { describe, expect, it } from 'vitest'
import type { RepoId } from '@/utils/repos'
import type { StageLinkTarget } from '@/types/board'
import type { SessionIndexEntry } from '@/types/session-index'
import type { AttachedAgent, ReconciledItem, WorkSession } from '@/types/state'
import type { StageTag } from '@/types/stage-session'
import { ticketSessionsFor } from '@/renderer/pipeline/ticket-sessions'
import { reconciledItem } from '../../../support/board-snapshot'
import { stageSession } from '../../../support/session-snapshot'
import { queuedAt, ticketAt } from '../../../support/tickets'

const REPO = 'repo-a' as RepoId
const TARGETS: readonly StageLinkTarget[] = [
  { number: 1, kind: 'issue' },
  { number: 2, kind: 'pull-request' },
]

function entry(id: string, startedAt: string, stage: StageTag | null = { agent: 'plan', number: 1, kind: 'issue' }): SessionIndexEntry {
  return { claudeSessionId: id, repoId: REPO, cwd: '/repo', branch: null, title: null, stage, flow: null, startedAt, endedAt: null, lastActiveAt: null, costUsd: null, operatorJoinedAt: null }
}

function work(sessionId: string, lastActivityAt: string): WorkSession {
  return { sessionId, title: null, lastActivityAt, activity: 'idle', match: 'branch' }
}

function agent(agentId: string, sessionId: string, lastActivityAt: string): AttachedAgent {
  return { agentId, agentType: 'x', stage: 'impl-agent', model: null, activity: 'idle', idleMs: 0, lastActivityAt, match: 'direct', sessionId }
}

function issue(overrides: Partial<ReconciledItem> = {}): ReconciledItem {
  return reconciledItem({ number: 1, ...overrides })
}

const T = (minute: number): string => new Date(Date.UTC(2026, 0, 1, 10, minute)).toISOString()

interface Case {
  readonly name: string
  readonly index?: readonly SessionIndexEntry[]
  readonly snapshots?: Parameters<typeof ticketSessionsFor>[0]['snapshots']
  readonly issue?: ReconciledItem
  readonly expected: readonly (readonly [string, string | null])[]
}

describe('ticketSessionsFor', () => {
  const cases: readonly Case[] = [
    {
      name: 'index entries out of order come back sorted',
      index: [entry('c', T(30), { agent: 'review', number: 2, kind: 'pull-request' }), entry('a', T(0)), entry('b', T(10), { agent: 'impl', number: 1, kind: 'issue' })],
      expected: [
        ['a', 'plan'],
        ['b', 'implement'],
        ['c', 'review'],
      ],
    },
    {
      name: 'an index entry plus its live snapshot gives one link',
      index: [entry('s1', T(0), { agent: 'impl', number: 1, kind: 'issue' })],
      snapshots: [stageSession({ repoId: REPO, stage: { agent: 'impl', number: 1, kind: 'issue' }, startedAt: T(0) })],
      expected: [['hosted-1', 'implement']],
    },
    {
      name: 'a live snapshot with no index row gives one link',
      snapshots: [stageSession({ repoId: REPO, stage: { agent: 'revise', number: 2, kind: 'pull-request' }, startedAt: T(5) })],
      expected: [['hosted-2', 'revision']],
    },
    {
      name: 'a seen agent whose session is already indexed is dropped',
      index: [entry('sess', T(0))],
      issue: issue({ agents: [agent('ag', 'sess', T(20))] }),
      expected: [['sess', 'plan']],
    },
    {
      name: 'a seen agent with no index row is its own link',
      issue: issue({ agents: [agent('ag', 'sess', T(20))] }),
      expected: [['agent-ag', 'implement']],
    },
    {
      name: 'a manual session that is also a stage session is dropped',
      index: [entry('sess', T(0))],
      issue: issue({ workSessions: [work('sess', T(5))] }),
      expected: [['sess', 'plan']],
    },
    {
      name: 'a manual session before any history has no phase',
      issue: issue({ workSessions: [work('mine', T(0))] }),
      expected: [['mine', null]],
    },
    {
      name: 'a manual session takes the phase the ticket was in',
      issue: issue({
        ticket: ticketAt('plan', queuedAt('new'), { ticket: 1, history: [{ at: T(1), action: 'x', actor: null, to: { stage: 'implement', status: 'queued' }, legacy: null }] }),
        workSessions: [work('mine', T(5))],
      }),
      expected: [['mine', 'implement']],
    },
    {
      name: 'an unparseable start time sorts last',
      index: [entry('bad', 'not-a-date'), entry('a', T(0))],
      expected: [
        ['a', 'plan'],
        ['bad', 'plan'],
      ],
    },
    {
      name: 'an equal start time is ordered by key',
      index: [entry('b', T(0)), entry('a', T(0))],
      expected: [
        ['a', 'plan'],
        ['b', 'plan'],
      ],
    },
    {
      name: 'issue and pull request sessions interleave by time',
      index: [entry('pr1', T(10), { agent: 'review', number: 2, kind: 'pull-request' }), entry('i2', T(20), { agent: 'impl', number: 1, kind: 'issue' }), entry('i1', T(0))],
      expected: [
        ['i1', 'plan'],
        ['pr1', 'review'],
        ['i2', 'implement'],
      ],
    },
  ]

  it.each(cases)('$name', ({ index = [], snapshots = [], issue: item = null, expected }) => {
    const { links } = ticketSessionsFor({ repoId: REPO, targets: TARGETS, index, snapshots, issue: item, pullRequest: null })
    expect(links.map((link) => [link.key, link.phase])).toEqual(expected)
  })
})
