import { describe, expect, it } from 'vitest'
import { bannerFor, entryBanners, entryHeaderPill, overrideFor, unmatchedOverrides, updateConfigState } from '@/renderer/pages/repositories/entry-model'
import { isConfigError } from '@/utils/repos'
import type { AppliedOverride, RepoId, RepoProblem, RepositoryEntry } from '@/utils/repos'
import { readyEntry } from '../../../../support/repo-config'

const RUN = { status: 'success', label: 'Running' } as const
const upgrade = { state: 'upgrade-required', repoVersion: '0.0', appVersion: '1.6' } as const
const newer = { state: 'update-port', repoVersion: '9.0', appVersion: '1.6' } as const
const current = { state: 'ready', repoVersion: '1.6', appVersion: '1.6' } as const

function notReady(problem: RepoProblem): RepositoryEntry {
  return { id: 'repo-a' as RepoId, path: '/repo', displayName: 'repo', problem, diagnostics: [] }
}

function override(path: string): AppliedOverride {
  return { path, value: 1, reason: 'why', portDefault: 5, source: 'CLAUDE.md' }
}

describe('isConfigError', () => {
  it.each([
    { problem: { kind: 'config-malformed', message: 'x' }, expected: true },
    { problem: { kind: 'config-invalid', violations: [] }, expected: true },
    { problem: { kind: 'directory-missing' }, expected: false },
    { problem: { kind: 'not-port-managed', carriedBy: [], ref: 'main' }, expected: false },
  ] satisfies readonly { problem: RepoProblem; expected: boolean }[])('$problem.kind', ({ problem, expected }) => {
    expect(isConfigError(problem)).toBe(expected)
  })
})

describe('entryHeaderPill', () => {
  it('shows a config error in danger', () => {
    expect(entryHeaderPill(notReady({ kind: 'config-malformed', message: 'x' }), RUN)).toEqual({ status: 'danger', label: 'Config error' })
  })

  it('shows another problem as idle', () => {
    expect(entryHeaderPill(notReady({ kind: 'directory-missing' }), RUN).status).toBe('idle')
  })

  it('shows Held for a held repository', () => {
    expect(entryHeaderPill(readyEntry({ compatibility: upgrade }), RUN)).toEqual({ status: 'attention', label: 'Held' })
  })

  it('falls back to the run pill', () => {
    expect(entryHeaderPill(readyEntry({ compatibility: current }), RUN)).toBe(RUN)
  })
})

describe('entryBanners', () => {
  const base = { name: 'o/a', keyMissing: false, stackingWarning: false }

  it('is empty for a healthy repository', () => {
    expect(entryBanners({ ...base, entry: readyEntry({ compatibility: current }) })).toEqual([])
  })

  it('lists stops before warnings', () => {
    const entry = readyEntry({ compatibility: upgrade, diagnostics: [{ kind: 'permissions-missing' }] })
    const banners = entryBanners({ ...base, entry, keyMissing: true, stackingWarning: true })
    expect(banners.map((b) => b.key)).toEqual(['key-missing', 'upgrade-required', 'diagnostic-0', 'stacking'])
    expect(banners.map((b) => b.tone)).toEqual(['danger', 'danger', 'attention', 'attention'])
  })

  it('offers Update port when the repository is newer than the app', () => {
    const banners = entryBanners({ ...base, entry: readyEntry({ compatibility: newer }) })
    expect(banners[0]).toMatchObject({ key: 'update-port', tone: 'danger', action: { kind: 'update-port' } })
  })

  it('carries an add-key action', () => {
    const banners = entryBanners({ ...base, entry: readyEntry({ compatibility: current }), keyMissing: true })
    expect(banners[0]?.action?.kind).toBe('add-key')
  })
})

describe('bannerFor', () => {
  it.each([
    { problem: { kind: 'config-malformed', message: 'x' }, action: 'open-config' },
    { problem: { kind: 'not-port-managed', carriedBy: [], ref: 'main' }, action: 'adopt' },
    { problem: { kind: 'directory-missing' }, action: undefined },
  ] satisfies readonly { problem: RepoProblem; action: string | undefined }[])('$problem.kind', ({ problem, action }) => {
    const banner = bannerFor(problem)
    expect(banner.tone).toBe('danger')
    expect(banner.action?.kind).toBe(action)
  })
})

describe('overrides on rows', () => {
  const overrides = [override('reviewCycleCap'), override('checks.deploy')]

  it('finds the override for a row path', () => {
    expect(overrideFor(overrides, 'reviewCycleCap')).toBe(overrides[0])
    expect(overrideFor(overrides, 'models.plan')).toBeNull()
  })

  it('keeps the overrides no row shows', () => {
    expect(unmatchedOverrides(overrides, ['reviewCycleCap'])).toEqual([overrides[1]])
  })
})

describe('updateConfigState', () => {
  const ready = { kind: 'ready', openPr: null } as const

  it.each([
    { name: 'no version', compatibility: undefined, plan: ready, kind: 'disabled' },
    { name: 'up to date', compatibility: current, plan: ready, kind: 'disabled' },
    { name: 'newer port', compatibility: newer, plan: ready, kind: 'disabled' },
    { name: 'plan loading', compatibility: upgrade, plan: { kind: 'loading' }, kind: 'disabled' },
    { name: 'plan unreadable', compatibility: upgrade, plan: { kind: 'unreadable' }, kind: 'disabled' },
    { name: 'open pull request', compatibility: upgrade, plan: { kind: 'ready', openPr: 4 }, kind: 'disabled' },
    { name: 'upgradable', compatibility: upgrade, plan: ready, kind: 'ready' },
  ] as const)('$name', ({ compatibility, plan, kind }) => {
    expect(updateConfigState(compatibility, plan).kind).toBe(kind)
  })
})
