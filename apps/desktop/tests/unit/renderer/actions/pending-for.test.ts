import { describe, expect, it } from 'vitest'
import { pendingFor } from '@/renderer/actions/pending-for'
import type { RepoId } from '@/utils/repos'

describe('pendingFor', () => {
  const a = { repoId: 'r1' as RepoId, number: 29 }

  it('is pending only for the item the mutation names', () => {
    expect(pendingFor(a, a)).toBe(true)
    expect(pendingFor(a, { repoId: 'r1' as RepoId, number: 34 })).toBe(false)
    expect(pendingFor(a, { repoId: 'r2' as RepoId, number: 29 })).toBe(false)
  })

  it('is never pending with nothing in flight', () => {
    expect(pendingFor(null, a)).toBe(false)
  })
})
