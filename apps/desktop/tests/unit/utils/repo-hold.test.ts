import { describe, expect, it } from 'vitest'
import { heldRepoIds, holdOf } from '@/utils/repo-hold'
import type { CompatibilityState, RepositoryEntry } from '@/utils/repos'
import { readyEntry } from '../../support/repo-config'

const withState = (state: CompatibilityState) => readyEntry({ compatibility: { state, repoVersion: '1.4', appVersion: '1.6' } })
const problem: RepositoryEntry = { id: 'repo-p' as RepositoryEntry['id'], path: '/p', displayName: 'p', problem: { kind: 'directory-missing' }, diagnostics: [], compatibility: { state: 'update-port', repoVersion: '1.8', appVersion: '1.6' } }

describe('holdOf', () => {
  it.each([
    { name: 'ready', entry: withState('ready'), expected: null },
    { name: 'upgrade available', entry: withState('upgrade-available'), expected: null },
    { name: 'upgrade required', entry: withState('upgrade-required'), expected: 'upgrade-required' },
    { name: 'update port', entry: withState('update-port'), expected: 'update-port' },
    { name: 'ready without compatibility', entry: readyEntry({ compatibility: undefined }), expected: 'upgrade-required' },
    { name: 'a problem entry', entry: problem, expected: null },
  ])('$name', ({ entry, expected }) => {
    expect(holdOf(entry)).toBe(expected)
  })
})

describe('heldRepoIds', () => {
  it('lists only the held repositories', () => {
    const held = readyEntry({ id: 'held' as RepositoryEntry['id'], compatibility: { state: 'upgrade-required', repoVersion: '0.0', appVersion: '1.6' } })
    const free = readyEntry({ id: 'free' as RepositoryEntry['id'] })
    expect([...heldRepoIds([held, free, problem])]).toEqual(['held'])
  })
})
