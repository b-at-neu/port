import { describe, expect, it } from 'vitest'
import { createRefreshMemo, createStackLinkMemo } from '@/main/pipeline/tick/ledger'
import type { RepoId } from '@/utils/repos'

const repo = 'acme/app' as RepoId
const other = 'acme/other' as RepoId

describe('createRefreshMemo landed', () => {
  it('records the landed head on an existing entry', () => {
    const memo = createRefreshMemo()
    memo.set(repo, 7, { sha: 'a1', count: 1 })
    memo.landed(repo, 7, 'b2', 1000)
    expect(memo.get(repo, 7)).toEqual({ sha: 'a1', count: 1, landed: { head: 'b2', atMs: 1000 } })
  })

  it('ignores a landed head for a pull request with no entry', () => {
    const memo = createRefreshMemo()
    memo.landed(repo, 7, 'b2', 1000)
    expect(memo.get(repo, 7)).toBeUndefined()
  })
})

describe('createStackLinkMemo', () => {
  it('returns undefined for a pair never linked', () => {
    expect(createStackLinkMemo().get(repo, 7)).toBeUndefined()
  })

  it('remembers the base per repository and number', () => {
    const memo = createStackLinkMemo()
    memo.set(repo, 7, 3, null)
    expect(memo.get(repo, 7)).toBe(3)
    expect(memo.get(other, 7)).toBeUndefined()
    expect(memo.get(repo, 8)).toBeUndefined()
  })

  it('lists only failures, and forgets cleared or pruned entries', () => {
    const memo = createStackLinkMemo()
    const failure = { number: 7, base: 3, cause: 'extension-missing', message: 'm', at: 'then' } as const
    memo.set(repo, 7, 3, failure)
    memo.set(repo, 8, 3, null)
    expect(memo.failures(repo)).toEqual([failure])
    memo.prune(repo, new Set([8]))
    expect(memo.failures(repo)).toEqual([])
    expect(memo.get(repo, 7)).toBeUndefined()
    memo.clear(repo, 8)
    expect(memo.get(repo, 8)).toBeUndefined()
  })
})
