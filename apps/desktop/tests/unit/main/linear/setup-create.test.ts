import { describe, expect, it } from 'vitest'
import type { LinearContext } from '@/main/linear/client'
import { createMissing, creatablesOf } from '@/main/linear/setup-create'
import type { LinearHttpResult, LinearSetupResult, LinearSetupSubject } from '@/types/linear'
import { resolveDisplayVocabulary } from '@/utils/labels/display'

const rateLimit = { remaining: null, resetAt: null }
const data = (value: unknown): LinearHttpResult => ({ ok: true, data: value, rateLimit })
const team = data({ teams: { nodes: [{ id: 't1', key: 'GAD', name: 'Gadgets' }] } })
const created = (field: string, success = true): LinearHttpResult => data({ [field]: { success } })

const subject: LinearSetupSubject = { tracker: 'linear', ticketPrefix: 'GAD', displayVocabulary: resolveDisplayVocabulary({ tracker: 'linear' }) }

function ctxWith(replies: LinearHttpResult[]): { ctx: LinearContext; queries: string[] } {
  const queries: string[] = []
  const ctx: LinearContext = {
    env: { LINEAR_API_KEY: 'key' },
    secrets: { read: () => Promise.resolve({ ok: true, value: null }), canStore: () => null, write: () => Promise.resolve({ ok: true }), remove: () => Promise.resolve({ ok: true }) },
    linearHttp: (request) => {
      queries.push(request.query)
      const next = replies.shift()
      if (next === undefined) throw new Error('unscripted')
      return Promise.resolve(next)
    },
  }
  return { ctx, queries }
}

const passed: LinearSetupResult = { kind: 'passed', team: 'GAD', checkedAt: '2026-01-01T00:00:00.000Z', warnings: [] }

const failed = (...problems: { kind: 'state-missing' | 'label-missing' | 'state-wrong-type'; name: string }[]): LinearSetupResult => ({
  kind: 'failed',
  team: 'GAD',
  checkedAt: '2026-01-01T00:00:00.000Z',
  problems: problems.map((p) => ({ ...p, team: 'GAD', type: 'backlog', message: p.name })),
  warnings: [],
})

describe('creatablesOf', () => {
  it.each([
    ['a passed check', passed, []],
    ['a wrong type', failed({ kind: 'state-wrong-type', name: 'Approved' }), []],
    ['a missing state', failed({ kind: 'state-missing', name: 'Revising' }), [{ kind: 'state', key: 'revising', name: 'Revising' }]],
    ['a missing label', failed({ kind: 'label-missing', name: 'Port' }), [{ kind: 'label', key: 'port', name: 'Port' }]],
  ])('%s', (_name, result, expected) => {
    expect(creatablesOf(subject, result)).toMatchObject(expected)
  })

  it('ignores a name the vocabulary does not know', () => {
    expect(creatablesOf(subject, failed({ kind: 'state-missing', name: 'Nonsense' }))).toEqual([])
  })
})

describe('createMissing', () => {
  const items = creatablesOf(subject, failed({ kind: 'state-missing', name: 'Revising' }, { kind: 'label-missing', name: 'Port' }))

  it('creates every item in order', async () => {
    const { ctx, queries } = ctxWith([team, created('workflowStateCreate'), created('issueLabelCreate')])
    expect(await createMissing(ctx, subject, items)).toEqual({ created: ['Revising', 'Port'], failure: null })
    expect(queries[1]).toContain('workflowStateCreate')
    expect(queries[2]).toContain('issueLabelCreate')
  })

  it('treats success false as a graphql failure and stops', async () => {
    const { ctx, queries } = ctxWith([team, created('workflowStateCreate', false)])
    const outcome = await createMissing(ctx, subject, items)
    expect(outcome).toMatchObject({ created: [], failure: { name: 'Revising', kind: 'graphql' } })
    expect(queries).toHaveLength(2)
  })

  it('names what was created and what remains when rights run out', async () => {
    const { ctx } = ctxWith([team, created('workflowStateCreate'), { ok: false, kind: 'http', status: 403, message: 'forbidden', rateLimit } as unknown as LinearHttpResult])
    const outcome = await createMissing(ctx, subject, items)
    expect(outcome.created).toEqual(['Revising'])
    expect(outcome.failure?.name).toBe('Port')
  })

  it('reports a missing team without creating anything', async () => {
    const { ctx, queries } = ctxWith([data({ teams: { nodes: [] } })])
    expect(await createMissing(ctx, subject, items)).toMatchObject({ created: [], failure: { kind: 'team-not-found' } })
    expect(queries).toHaveLength(1)
  })
})
