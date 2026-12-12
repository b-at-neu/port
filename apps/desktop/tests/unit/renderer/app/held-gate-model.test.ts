import { describe, expect, it } from 'vitest'
import { heldScreenOf } from '@/renderer/app/held-gate-model'
import type { RepoId } from '@/utils/repos'
import { readyEntry } from '../../../support/repo-config'

const HELD = 'held' as RepoId
const FREE = 'free' as RepoId
const entries = [
  readyEntry({ id: HELD, compatibility: { state: 'upgrade-required', repoVersion: '0.0', appVersion: '1.6' } }),
  readyEntry({ id: FREE }),
]

describe('heldScreenOf', () => {
  it.each(['/board', '/needs-you', '/backlog', '/releases'])('gates %s for a held repository', (pathname) => {
    expect(heldScreenOf(pathname, HELD, entries)).toMatchObject({ repoId: HELD, cause: 'upgrade-required' })
  })

  it.each([
    { name: 'a ready repository', pathname: '/board', repo: FREE },
    { name: 'an unknown repository', pathname: '/board', repo: 'nope' as RepoId },
    { name: 'no repository scope', pathname: '/board', repo: null },
    { name: 'settings', pathname: '/settings', repo: HELD },
    { name: 'a repository settings page', pathname: '/settings/repositories/$repoId', repo: HELD },
  ])('does not gate $name', ({ pathname, repo }) => {
    expect(heldScreenOf(pathname, repo, entries)).toBeNull()
  })
})
