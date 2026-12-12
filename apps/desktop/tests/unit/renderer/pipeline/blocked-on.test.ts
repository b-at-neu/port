import { describe, expect, it } from 'vitest'
import { blockedOnOf } from '@/renderer/pipeline/blocked-on'
import type { HostedSessionSnapshot, SessionPhase } from '@/types/hosting'
import type { Ticket } from '@/types/ticket'
import type { Run } from '@/utils/pipeline/ticket'
import type { RepoId } from '@/utils/repos'
import { reconciledItem } from '../../../support/board-snapshot'
import { runOf, ticketOf } from '../../../support/tickets'
import { stageSession } from '../../../support/session-snapshot'

const REPO = 'repo-a' as RepoId
const NUMBER = 7
const ticket = { issue: reconciledItem({ number: NUMBER, kind: 'issue' }), pullRequest: null } as unknown as Ticket

function session(phase: SessionPhase, reason: string | null, isError = false): HostedSessionSnapshot {
  return stageSession({
    repoId: REPO,
    phase,
    stage: { agent: 'impl', number: NUMBER, kind: 'issue' },
    lastResult: { subtype: isError ? 'error' : 'success', isError, text: 'stopped', at: '2026-01-01T00:00:00Z' },
    recordedHandback: reason === null ? null : { kind: 'blocked', reason, command: null, runId: 'r', at: 1 },
  })
}

describe('blockedOnOf — a blocked report', () => {
  it.each([
    ['ready with blocked', session('ready', 'no access'), { kind: 'blocked', text: 'no access' }],
    ['a long reason is capped', session('ready', 'x'.repeat(130)), { kind: 'blocked', text: `${'x'.repeat(120)}…` }],
    ['ready with no report', session('ready', null), null],
    ['streaming after blocked', session('streaming', 'no access'), null],
    ['interrupting after blocked', session('interrupting', 'no access'), null],
    ['ready with an error result', session('ready', 'no access', true), null],
  ] as const)('%s', (_name, hostedSession, expected) => {
    const blockedOn = blockedOnOf({ ticket, blocked: false, sessions: [hostedSession], repoId: REPO })
    expect(blockedOn?.session?.kind ?? null).toEqual(expected?.kind ?? null)
    expect(blockedOn?.session?.text ?? null).toEqual(expected?.text ?? null)
    if (expected === null) expect(blockedOn).toBeNull()
  })
})

const ASKING = { questions: [{ header: 'Branch', question: 'Which branch?' }, { header: 'Db', question: 'Which db?' }], at: '2026-01-01T00:00:00.000Z' }

function askingTicket(run: Partial<Run>): Ticket {
  return { issue: reconciledItem({ number: NUMBER, kind: 'issue', ticket: ticketOf({ ticket: NUMBER, runs: [runOf({ asking: ASKING, ...run })] }) }), pullRequest: null } as unknown as Ticket
}

describe('blockedOnOf — a pending ask_human call', () => {
  it.each([
    ['an open run asking', {}, 'Which branch?'],
    ['an ended run with a stale asking', { endedAt: '2026-01-01T00:01:00.000Z' }, null],
    ['an interrupted run with a stale asking', { interruption: { reason: 'crash', detail: null, at: '2026-01-01T00:01:00.000Z', resetsAt: null } }, null],
    ['a run with no session', { sessionKey: null }, null],
  ] as const)('%s', (_name, run, expected) => {
    const blockedOn = blockedOnOf({ ticket: askingTicket(run), blocked: false, sessions: [], repoId: REPO })
    expect(blockedOn?.session?.kind ?? null).toEqual(expected === null ? null : 'questions')
    expect(blockedOn?.session?.text ?? null).toEqual(expected)
  })

  it('a live blocked session wins over the asking run', () => {
    const blockedOn = blockedOnOf({ ticket: askingTicket({}), blocked: false, sessions: [session('ready', 'no access')], repoId: REPO })
    expect(blockedOn?.session).toMatchObject({ kind: 'blocked', text: 'no access' })
  })
})
