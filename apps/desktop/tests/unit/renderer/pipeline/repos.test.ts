import { describe, expect, it } from 'vitest'
import type { BoardSnapshot } from '@/types/board'
import { readyRepositories } from '@/renderer/pipeline/repos'

function snapshotOf(repositories: readonly { readonly repoId: string; readonly ok: boolean }[]): Pick<BoardSnapshot, 'state'> {
  return { state: { repositories } } as unknown as Pick<BoardSnapshot, 'state'>
}

describe('readyRepositories', () => {
  it.each([
    { name: 'no repositories', input: [], expected: [] },
    { name: 'only ready ones', input: [{ repoId: 'a', ok: true }, { repoId: 'b', ok: true }], expected: ['a', 'b'] },
    { name: 'a mix keeps order and drops the unreadable', input: [{ repoId: 'a', ok: false }, { repoId: 'b', ok: true }, { repoId: 'c', ok: false }], expected: ['b'] },
    { name: 'none ready', input: [{ repoId: 'a', ok: false }], expected: [] }
  ])('$name', ({ input, expected }) => {
    expect(readyRepositories(snapshotOf(input)).map((repo) => repo.repoId)).toEqual(expected)
  })
})
