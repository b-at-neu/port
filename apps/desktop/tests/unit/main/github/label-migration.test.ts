import { describe, expect, it } from 'vitest'
import { parseLabelFacts, type LabelFactsRequest } from '@/main/github/label-migration'

const request: LabelFactsRequest = {
  old: [
    { key: 'ready', name: 'ready' },
    { key: 'blocked', name: 'blocked' },
  ],
  current: [{ key: 'port', name: 'port' }],
}

const connection = (numbers: number[], totalCount = numbers.length) => ({ totalCount, nodes: numbers.map((number) => ({ number, labels: { nodes: [{ name: 'ready' }] } })) })
const oldLabel = (issues: ReturnType<typeof connection>) => ({ name: 'ready', color: 'D8B4FE', issues, pullRequests: connection([]) })
const body = (repository: Record<string, unknown>, extra: object = {}): string => JSON.stringify({ data: { repository }, ...extra })

describe('parseLabelFacts', () => {
  it('parses a full reply, with absent labels as null', () => {
    const result = parseLabelFacts(body({ o0: oldLabel(connection([3, 4])), o1: null, n0: { name: 'port', color: '172554' } }), request)
    expect(result).toMatchObject({ ok: true, facts: { old: { blocked: null }, current: { port: { name: 'port' } } } })
    expect(result.ok && result.facts.old.ready).toMatchObject({ total: 2, truncated: false, items: [{ kind: 'issue', number: 3, labels: ['ready'] }, { number: 4 }] })
  })

  it('marks a label truncated when it has more items than were returned', () => {
    const result = parseLabelFacts(body({ o0: oldLabel(connection([1], 150)), o1: null, n0: null }), request)
    expect(result.ok && result.facts.old.ready).toMatchObject({ truncated: true, total: 150 })
  })

  it.each([
    ['an error on one alias', body({ o0: null, o1: null, n0: null }, { errors: [{ message: 'boom', path: ['repository', 'o0'] }] })],
    ['an error with no path', body({ o0: null, o1: null, n0: null }, { errors: [{ message: 'boom' }] })],
    ['a missing alias', body({ o0: null, n0: null })],
    ['a reply that is not JSON', 'oops'],
  ])('fails the whole read on %s', (_name, reply) => {
    expect(parseLabelFacts(reply, request).ok).toBe(false)
  })
})
