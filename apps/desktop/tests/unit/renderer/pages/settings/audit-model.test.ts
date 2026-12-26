import { describe, expect, it } from 'vitest'
import { matchesResult, shortRepo, targetOf, ticketOf } from '@/renderer/pages/settings/audit/model'
import type { AuditEntry, AuditTarget } from '@/types/writes'
import type { RepoId } from '@/utils/repos'

const BASE = { at: '2026-01-01T00:00:00.000Z', repo: 'acme/widgets', repoId: 'r' as RepoId, call: null }

const label = (kind: 'issue' | 'pull-request'): AuditEntry => ({ ...BASE, kind, number: 41, action: 'pause', ownership: 'app', precondition: null, observed: null, commentBytes: null, result: { kind: 'no-op' } })
const ticket = (number: number | null, key: string | null): AuditEntry => ({ ...BASE, action: 'ticket-create', number, related: null, key, relatedKey: null, bodyBytes: null, titleChanged: false, ownership: 'app', result: 'applied', failure: null, refusal: null })
const reclaim = (issue: number | null): AuditEntry => ({ ...BASE, action: 'worktree-reclaim', issue, force: null, removed: [], failed: [], result: 'applied', failure: null })
const purge: AuditEntry = { ...BASE, action: 'worktree-purge', path: '/tmp/x', result: 'deleted', failure: null }
const rerun: AuditEntry = { ...BASE, action: 'observe-rerun-checks', number: 7, check: 'ci', runId: '1', result: 'applied', failure: null }
const analyze = (number: number | null): AuditEntry => ({ ...BASE, action: 'analyze-pr', branch: 'b', number, paths: [], result: 'opened', failure: null })
const allow: AuditEntry = { ...BASE, action: 'allow-propose', rule: 'Bash(git *)', result: 'applied', failure: null }
const push: AuditEntry = { ...BASE, action: 'branch-push', branch: 'b', sha: 'abc', commits: 1, forced: false, result: 'applied', failure: null }

describe('ticketOf', () => {
  it.each<[string, AuditEntry, string | null]>([
    ['label on an issue', label('issue'), '#41'],
    ['label on a pull request', label('pull-request'), null],
    ['ticket with a key', ticket(12, 'ENG-12'), 'ENG-12'],
    ['ticket with only a number', ticket(12, null), '#12'],
    ['ticket with neither', ticket(null, null), null],
    ['reclaim for an issue', reclaim(9), '#9'],
    ['reclaim for none', reclaim(null), null],
    ['rerun', rerun, null],
    ['branch push', push, null],
  ])('%s', (_name, entry, expected) => {
    expect(ticketOf(entry)).toBe(expected)
  })
})

describe('targetOf', () => {
  it.each<[string, AuditEntry, AuditTarget]>([
    ['label on an issue', label('issue'), { kind: 'ticket' }],
    ['label on a pull request', label('pull-request'), { kind: 'pull-request', number: 41 }],
    ['ticket', ticket(12, 'ENG-12'), { kind: 'ticket' }],
    ['reclaim', reclaim(null), { kind: 'worktree' }],
    ['purge', purge, { kind: 'worktree' }],
    ['rerun', rerun, { kind: 'pull-request', number: 7 }],
    ['analyze with a pull request', analyze(5), { kind: 'pull-request', number: 5 }],
    ['analyze without one', analyze(null), { kind: 'repository' }],
    ['allow', allow, { kind: 'repository' }],
    ['branch push', push, { kind: 'repository' }],
  ])('%s', (_name, entry, expected) => {
    expect(targetOf(entry)).toEqual(expected)
  })
})

describe('matchesResult', () => {
  it.each([
    { tone: 'success', filter: 'all', matches: true },
    { tone: 'danger', filter: 'all', matches: true },
    { tone: 'danger', filter: 'danger', matches: true },
    { tone: 'attention', filter: 'danger', matches: false },
    { tone: 'idle', filter: 'idle', matches: true },
    { tone: 'success', filter: 'attention', matches: false },
  ] as const)('$tone against $filter', ({ tone, filter, matches }) => {
    expect(matchesResult({ outcome: { tone, label: '' } }, filter)).toBe(matches)
  })
})

describe('shortRepo', () => {
  it('drops the owner', () => {
    expect(shortRepo('acme/widgets')).toBe('widgets')
  })
})
