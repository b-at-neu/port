import { describe, expect, it } from 'vitest'
import { notReadyCopy } from '@/renderer/pages/board/copy'
import type { PipelineFailureKind } from '@/types/github'
import type { RepositoryState } from '@/types/state'
import type { RepoId } from '@/utils/repos'

const REPO = 'repo-a' as RepoId
const AT = '2026-01-01T00:00:00Z'
const freshness = { github: { unavailable: 'unavailable' }, itemStates: { unavailable: 'no re-check needed' }, sessions: { at: AT }, worktrees: { at: AT }, denials: { at: AT } } as const

function githubUnavailableState(kind: PipelineFailureKind, message = kind): Extract<RepositoryState, { ok: false }> {
  return { ok: false, repoId: REPO, repo: 'o/a', displayName: 'o/a', reason: 'github-unavailable', kind, message, freshness }
}

describe('notReadyCopy for github-unavailable states', () => {
  it.each([
    { kind: 'app-not-installed' as PipelineFailureKind, expected: /port GitHub App is not installed/ },
    { kind: 'service-unreachable' as PipelineFailureKind, expected: /token service is unreachable/ },
    { kind: 'unauthenticated' as PipelineFailureKind, expected: /signed out/ },
    { kind: 'network' as PipelineFailureKind, expected: /Couldn't reach GitHub/ },
  ])('$kind shows specific copy', ({ kind, expected }) => {
    expect(notReadyCopy(githubUnavailableState(kind))).toMatch(expected)
  })

  it('app-not-installed does not say "Retrying automatically"', () => {
    expect(notReadyCopy(githubUnavailableState('app-not-installed'))).not.toMatch(/Retrying automatically/)
  })

  it('service-unreachable does not say "Retrying automatically"', () => {
    expect(notReadyCopy(githubUnavailableState('service-unreachable'))).not.toMatch(/Retrying automatically/)
  })
})
