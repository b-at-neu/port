import { describe, expect, it } from 'vitest'
import { firstReadyRepo, scopeRedirectRepo } from '@/renderer/app/repo-nav-model'
import type { RepoId } from '@/utils/repos'

const A = 'repo-a' as RepoId
const B = 'repo-b' as RepoId
const READY: readonly RepoId[] = [A, B]

describe('firstReadyRepo', () => {
  it.each([
    { name: 'first ready candidate wins', candidates: [B, A], ready: READY, expected: B },
    { name: 'skips null and unknown candidates', candidates: [null, 'nope', A], ready: READY, expected: A },
    { name: 'no candidate is ready', candidates: ['nope'], ready: READY, expected: A },
    { name: 'no candidates', candidates: [], ready: READY, expected: A },
    { name: 'no ready repos', candidates: [A], ready: [], expected: null },
  ])('$name', ({ candidates, ready, expected }) => {
    expect(firstReadyRepo(candidates, ready)).toBe(expected)
  })
})

describe('scopeRedirectRepo', () => {
  it.each([
    { name: 'valid repo is left alone', requested: B, fallback: [], ready: READY, expected: null },
    { name: 'missing repo goes to the first ready', requested: null, fallback: [], ready: READY, expected: A },
    { name: 'unknown repo goes to the first ready', requested: 'nope', fallback: [], ready: READY, expected: A },
    { name: 'not-ready repo goes to the first ready', requested: 'repo-c', fallback: [], ready: READY, expected: A },
    { name: 'board item fallback wins', requested: null, fallback: [B], ready: READY, expected: B },
    { name: 'item repo not ready falls to the first ready', requested: null, fallback: ['repo-c'], ready: READY, expected: A },
    { name: 'no ready repos leaves the URL alone', requested: null, fallback: [], ready: [], expected: null },
    { name: 'no ready repos with an unknown request', requested: 'nope', fallback: [A], ready: [], expected: null },
  ])('$name', ({ requested, fallback, ready, expected }) => {
    expect(scopeRedirectRepo(requested, fallback, ready)).toBe(expected)
  })
})
