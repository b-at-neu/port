import { describe, expect, it } from 'vitest'
import { actorRows, commandRows, denialRows, hitLines, notice, repoOptions, ticketRef } from '@/renderer/pages/settings/denials/model'
import type { RepoInspection } from '@/renderer/pages/settings/denials/model'
import type { DenialLedgerRead } from '@/types/denial-ledger'
import type { ActorGroup, ShapeGroup } from '@/types/local'
import type { DenialHit, DenialLedgerEntry } from '@/utils/pipeline/denial-ledger'
import type { RepoId } from '@/utils/repos'

const A = 'repo-a' as RepoId
const B = 'repo-b' as RepoId
const GONE = 'repo-gone' as RepoId

function hit(at: string, agent: DenialHit['agent'] = 'impl', number = 7): DenialHit {
  return { at, toolName: 'Bash', inputSummary: 'curl example.com', agent, number }
}

function entry(rule: string, count: number, lastSeenAt: string, recent: readonly DenialHit[] = [hit(lastSeenAt)]): DenialLedgerEntry {
  return { ...hit(lastSeenAt), rule, count, firstSeenAt: '2026-01-01T00:00:00.000Z', lastSeenAt, recent: [...recent] }
}

const names = new Map<RepoId, string>([
  [A, 'acme/a'],
  [B, 'acme/b'],
])

const read: DenialLedgerRead = {
  unreadable: null,
  repositories: [
    { repoId: A, entries: [entry('curl', 5, '2026-01-03T00:00:00.000Z'), entry('docker', 5, '2026-01-04T00:00:00.000Z'), entry('wget', 9, '2026-01-02T00:00:00.000Z')] },
    { repoId: B, entries: [entry('curl', 1, '2026-01-05T00:00:00.000Z')] },
  ],
}

const labels = (rows: ReturnType<typeof denialRows>) => rows.map((row) => `${row.repoName}:${row.entry.rule}`)

describe('denialRows', () => {
  it.each([
    { name: 'last seen first', sort: 'lastSeen' as const, repoId: null, expected: ['acme/b:curl', 'acme/a:docker', 'acme/a:curl', 'acme/a:wget'] },
    { name: 'most hits, ties by last seen', sort: 'count' as const, repoId: null, expected: ['acme/a:wget', 'acme/a:docker', 'acme/a:curl', 'acme/b:curl'] },
    { name: 'one repository', sort: 'lastSeen' as const, repoId: B, expected: ['acme/b:curl'] },
    { name: 'an unknown repository', sort: 'lastSeen' as const, repoId: GONE, expected: [] },
  ])('$name', ({ sort, repoId, expected }) => {
    expect(labels(denialRows(read, { repoId, sort, names }))).toEqual(expected)
  })

  it('breaks a full tie by rule', () => {
    const tied: DenialLedgerRead = { unreadable: null, repositories: [{ repoId: A, entries: [entry('b', 2, '2026-01-01T00:00:00.000Z'), entry('a', 2, '2026-01-01T00:00:00.000Z')] }] }
    expect(denialRows(tied, { repoId: null, sort: 'count', names }).map((row) => row.entry.rule)).toEqual(['a', 'b'])
  })

  it('keys the same rule in two repositories apart', () => {
    const keys = denialRows(read, { repoId: null, sort: 'lastSeen', names }).map((row) => row.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('gives an empty read no rows', () => {
    expect(denialRows({ unreadable: null, repositories: [] }, { repoId: null, sort: 'count', names })).toEqual([])
  })

  it('names an unregistered repository by its id', () => {
    const rows = denialRows({ unreadable: null, repositories: [{ repoId: GONE, entries: [entry('curl', 1, '2026-01-01T00:00:00.000Z')] }] }, { repoId: null, sort: 'count', names })
    expect(rows[0]?.repoName).toBe('repo-gone')
  })

  it('does not mutate its input', () => {
    const before = JSON.stringify(read)
    denialRows(read, { repoId: null, sort: 'count', names })
    expect(JSON.stringify(read)).toBe(before)
  })
})

function shape(name: string, deny: number, lastSeen: string): ShapeGroup {
  return { shape: name, counts: { deny, miss: 0, gateClear: 0, hookError: 0, undecided: 0, total: deny }, actorCount: 1, firstSeen: lastSeen, lastSeen, sample: name, burst: null }
}

function actor(key: string, deny: number, lastSeen: string): ActorGroup {
  return { key, actor: null, attribution: null, counts: { deny, miss: 0, gateClear: 0, hookError: 0, undecided: 0, total: deny }, firstSeen: lastSeen, lastSeen, shapeCount: 1 }
}

function inspection(repoId: RepoId, repoName: string, byShape: readonly ShapeGroup[], byActor: readonly ActorGroup[]): RepoInspection {
  const present = { ok: true, present: true, path: '', readAt: '', byShape, byActor }
  return { repoId, repoName, inspection: present as unknown as RepoInspection['inspection'] }
}

const inspections: readonly RepoInspection[] = [
  inspection(A, 'acme/a', [shape('curl', 2, '2026-01-02T00:00:00.000Z'), shape('git push', 5, '2026-01-01T00:00:00.000Z')], [actor('s1', 3, '2026-01-02T00:00:00.000Z')]),
  inspection(B, 'acme/b', [shape('curl', 4, '2026-01-03T00:00:00.000Z')], [actor('s1', 9, '2026-01-01T00:00:00.000Z')]),
  { repoId: GONE, repoName: 'gone', inspection: { ok: true, present: false, path: '', readAt: '' } },
]

describe('commandRows and actorRows', () => {
  it.each([
    { name: 'most hits first', sort: 'count' as const, command: ['acme/a:git push', 'acme/b:curl', 'acme/a:curl'], actors: ['acme/b:s1', 'acme/a:s1'] },
    { name: 'last seen first', sort: 'lastSeen' as const, command: ['acme/b:curl', 'acme/a:curl', 'acme/a:git push'], actors: ['acme/a:s1', 'acme/b:s1'] },
  ])('flattens every repository, $name', ({ sort, command, actors }) => {
    expect(commandRows(inspections, sort).map((row) => `${row.repoName}:${row.group.shape}`)).toEqual(command)
    expect(actorRows(inspections, sort).map((row) => `${row.repoName}:${row.group.key}`)).toEqual(actors)
  })

  it('keys the same command in two repositories apart', () => {
    const keys = commandRows(inspections, 'count').map((row) => row.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('gives a repository without a log no rows', () => {
    expect(commandRows(inspections.slice(2), 'count')).toEqual([])
  })
})

describe('repoOptions', () => {
  it('lists ready repositories plus ledger-only ones, sorted, without duplicates', () => {
    const ready = [
      { id: B, config: { repo: 'acme/b' } },
      { id: A, config: { repo: 'acme/a' } },
    ]
    const withGone: DenialLedgerRead = { unreadable: null, repositories: [...read.repositories, { repoId: GONE, entries: [] }] }
    expect(repoOptions(ready, withGone)).toEqual([
      { repoId: A, label: 'acme/a' },
      { repoId: B, label: 'acme/b' },
      { repoId: GONE, label: 'repo-gone' },
    ])
  })
})

describe('hitLines', () => {
  it('lists the newest hit first', () => {
    const lines = hitLines(entry('curl', 3, '2026-01-03T00:00:00.000Z', [hit('2026-01-01T00:00:00.000Z'), hit('2026-01-02T00:00:00.000Z'), hit('2026-01-03T00:00:00.000Z')]))
    expect(lines.map((line) => line.at)).toEqual(['2026-01-03T00:00:00.000Z', '2026-01-02T00:00:00.000Z', '2026-01-01T00:00:00.000Z'])
    expect(new Set(lines.map((line) => line.key)).size).toBe(3)
  })

  it.each([
    { agent: 'plan' as const, expected: '#7' },
    { agent: 'impl' as const, expected: '#7' },
    { agent: 'review' as const, expected: 'PR#7' },
    { agent: 'revise' as const, expected: 'PR#7' },
  ])('renders $agent as $expected', ({ agent, expected }) => {
    expect(ticketRef(agent, 7)).toBe(expected)
    expect(hitLines(entry('curl', 1, '2026-01-01T00:00:00.000Z', [hit('2026-01-01T00:00:00.000Z', agent)]))[0]?.ticket).toBe(expected)
  })
})

describe('notice', () => {
  it.each([
    { name: 'readable', unreadable: null, expected: null },
    { name: 'rebuilt', unreadable: 'reset', expected: { kind: 'reset' } },
    { name: 'I/O failure', unreadable: 'EACCES: permission denied', expected: { kind: 'error', message: 'EACCES: permission denied' } },
  ])('$name', ({ unreadable, expected }) => {
    expect(notice({ unreadable, repositories: [] })).toEqual(expected)
  })
})
