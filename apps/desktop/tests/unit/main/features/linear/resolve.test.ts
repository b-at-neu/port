import { describe, expect, it, vi } from 'vitest'
import type { AppContext } from '@/main/app/context'
import type { LinearSetupGate, LinearSetupResult, LinearSetupSubject } from '@/types/linear'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { callAction, createTestContext } from '../../../../support/context'

const ID = 'repo-a' as RepoId

const unmanaged: RepositoryEntry = { id: ID, path: '/repo', displayName: 'repo', problem: { kind: 'not-port-managed', carriedBy: [], ref: 'origin/dev' }, diagnostics: [] }
const broken: RepositoryEntry = { id: ID, path: '/repo', displayName: 'repo', problem: { kind: 'config-malformed', message: 'bad' }, diagnostics: [] }

const passed: LinearSetupResult = { team: 'ENG', checkedAt: '2026-01-01T00:00:00Z', kind: 'passed', warnings: [] }

function scriptedGate(seen: LinearSetupSubject[]): LinearSetupGate {
  return {
    verdict: () => Promise.resolve(passed),
    run: (subject) => {
      seen.push(subject)
      return Promise.resolve(passed)
    },
    invalidate: () => undefined,
    failed: () => undefined,
  }
}

function setupOf(entry: RepositoryEntry) {
  const seen: LinearSetupSubject[] = []
  const watcher = { republish: vi.fn(), refresh: vi.fn() } as unknown as AppContext['live']['watcher']
  const ctx = createTestContext({ repositories: [entry], linearSetup: scriptedGate(seen), live: { watcher } })
  return { ctx, seen }
}

describe('linear.setup on an unmanaged repository', () => {
  it('checks the team against the default Linear vocabulary', async () => {
    const { ctx, seen } = setupOf(unmanaged)
    const reply = await callAction(ctx, 'linear.setup', { repoId: ID, teamKey: 'ENG' })
    expect(reply.ok).toBe(true)
    expect(seen[0]).toMatchObject({ tracker: 'linear', ticketPrefix: 'ENG' })
    expect(seen[0]?.displayVocabulary.labels.map((label) => label.name)).toContain('Planning')
  })

  it.each([
    ['no team key', unmanaged, undefined],
    ['a repository that is broken for another reason', broken, 'ENG'],
  ] as const)('is not ready with %s', async (_name, entry, teamKey) => {
    const { ctx, seen } = setupOf(entry)
    const reply = await callAction(ctx, 'linear.setup', { repoId: ID, teamKey })
    expect(reply).toMatchObject({ ok: false, kind: 'not-ready' })
    expect(seen).toEqual([])
  })

  it('creates nothing there', async () => {
    const { ctx, seen } = setupOf(unmanaged)
    const reply = await callAction(ctx, 'linear.createMissing', { repoId: ID, teamKey: 'ENG' })
    expect(reply).toMatchObject({ ok: false, kind: 'not-ready' })
    expect(seen).toEqual([])
  })
})
