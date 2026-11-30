import { describe, expect, it } from 'vitest'
import { issuesUpdatedSince, readTeam } from '@/main/linear/reads'
import type { LinearContext } from '@/main/linear/client'
import type { LinearHttpResult } from '@/types/linear'

const rateLimit = { remaining: null, resetAt: null }
const data = (value: unknown): LinearHttpResult => ({ ok: true, data: value, rateLimit })

function ctxWith(replies: LinearHttpResult[]): { ctx: LinearContext; variables: Record<string, unknown>[] } {
  const variables: Record<string, unknown>[] = []
  const ctx: LinearContext = {
    env: { LINEAR_API_KEY: 'key' },
    secrets: { read: () => Promise.resolve({ ok: true, value: null }), canStore: () => null, write: () => Promise.resolve({ ok: true }), remove: () => Promise.resolve({ ok: true }) },
    linearHttp: (request) => {
      variables.push(request.variables)
      const next = replies.shift()
      if (next === undefined) throw new Error('unscripted')
      return Promise.resolve(next)
    },
  }
  return { ctx, variables }
}

const page = (nodes: { id: string; updatedAt: string }[], next: string | null): LinearHttpResult =>
  data({ issues: { nodes: nodes.map((node) => ({ ...node, identifier: `ENG-${node.id}` })), pageInfo: { hasNextPage: next !== null, endCursor: next } } })

describe('readTeam', () => {
  it('returns team-not-found for zero nodes', async () => {
    const { ctx } = ctxWith([data({ teams: { nodes: [] } })])
    expect(await readTeam(ctx, 'ZZZ')).toMatchObject({ ok: false, kind: 'team-not-found' })
  })

  it('returns the team', async () => {
    const { ctx } = ctxWith([data({ teams: { nodes: [{ id: 't', key: 'ENG', name: 'Eng' }] } })])
    expect(await readTeam(ctx, 'ENG')).toEqual({ ok: true, value: { id: 't', key: 'ENG', name: 'Eng' } })
  })

  it('reports a schema mismatch as unparseable', async () => {
    const { ctx } = ctxWith([data({ teams: 'nope' })])
    expect(await readTeam(ctx, 'ENG')).toMatchObject({ ok: false, kind: 'unparseable' })
  })
})

describe('issuesUpdatedSince', () => {
  it('keeps the cursor at since when nothing changed', async () => {
    const { ctx } = ctxWith([page([], null)])
    expect(await issuesUpdatedSince(ctx, 'ENG', '2026-01-01T00:00:00.000Z')).toEqual({ ok: true, value: { changed: [], cursor: '2026-01-01T00:00:00.000Z', complete: true } })
  })

  it('advances the cursor to the max updatedAt and follows endCursor', async () => {
    const { ctx, variables } = ctxWith([page([{ id: '1', updatedAt: '2026-01-03T00:00:00.000Z' }], 'c1'), page([{ id: '2', updatedAt: '2026-01-02T00:00:00.000Z' }], null)])
    const result = await issuesUpdatedSince(ctx, 'ENG', '2026-01-01T00:00:00.000Z')
    expect(result).toMatchObject({ ok: true, value: { cursor: '2026-01-03T00:00:00.000Z', complete: true } })
    expect(result.ok && result.value.changed.map((issue) => issue.id)).toEqual(['1', '2'])
    expect(variables.map((v) => v['cursor'])).toEqual([null, 'c1'])
  })

  it('stops at the page cap with complete false', async () => {
    const { ctx, variables } = ctxWith(Array.from({ length: 11 }, () => page([{ id: '1', updatedAt: '2026-01-02T00:00:00.000Z' }], 'more')))
    const result = await issuesUpdatedSince(ctx, 'ENG', '2026-01-01T00:00:00.000Z')
    expect(result).toMatchObject({ ok: true, value: { complete: false } })
    expect(variables).toHaveLength(10)
  })

  it('fails the whole call when a later page fails', async () => {
    const { ctx } = ctxWith([page([{ id: '1', updatedAt: '2026-01-02T00:00:00.000Z' }], 'c1'), { ok: false, kind: 'network', message: 'down', resetAt: null }])
    expect(await issuesUpdatedSince(ctx, 'ENG', '2026-01-01T00:00:00.000Z')).toMatchObject({ ok: false, kind: 'network' })
  })
})
