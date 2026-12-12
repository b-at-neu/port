import { describe, expect, it } from 'vitest'
import { repositoriesDependency } from '@/renderer/pages/repositories/model'
import { readinessOf } from '@/renderer/components/readiness'
import type { QueryLike } from '@/renderer/components/readiness'
import type { ReposListResponse } from '@/types/ipc'

describe('repositoriesDependency', () => {
  it.each<readonly [string, QueryLike<ReposListResponse>, 'loading' | 'error' | 'ready']>([
    ['pending', { data: undefined, status: 'pending' }, 'loading'],
    ['rejected', { data: undefined, status: 'error', error: { message: 'nope' } }, 'error'],
    ['an unreadable registry', { data: { ok: false, kind: 'registry-unreadable', message: 'nope' }, status: 'success' }, 'error'],
    ['an empty registry', { data: { ok: true, repositories: [] }, status: 'success' }, 'ready'],
  ])('%s', (_name, query, kind) => {
    expect(readinessOf([repositoriesDependency(query)], false).kind).toBe(kind)
  })
})
