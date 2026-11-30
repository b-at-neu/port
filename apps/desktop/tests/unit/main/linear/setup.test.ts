import { describe, expect, it } from 'vitest'
import { checkLinearSetup, evaluateSetup, type SetupAutomation } from '@/main/linear/setup'
import type { LinearContext } from '@/main/linear/client'
import type { LinearHttpResult, LinearSetupSubject } from '@/types/linear'
import { resolveDisplayVocabulary } from '@/utils/labels/display'

const subject = (states: Record<string, string> = {}): LinearSetupSubject => ({ tracker: 'linear', ticketPrefix: 'ENG', displayVocabulary: resolveDisplayVocabulary({ tracker: 'linear', states }) })

const state = (name: string, type = 'started') => ({ id: name, name, type })
const label = (name: string, team: string | null = null, isGroup = false) => ({ id: name, name, isGroup, team: team === null ? null : { id: team } })
const STATES = ['Planning', 'Implementing', 'Reviewing', 'Revising', 'Approved'].map((name) => state(name))
const LABELS = [label('Port'), label('Needs you')]

const read = (states = STATES, labels = LABELS, hasNextPage = false) => ({ teams: { nodes: [{ id: 'team-1', key: 'ENG', name: 'Eng', states: { nodes: states, pageInfo: { hasNextPage } } }] }, issueLabels: { nodes: labels } })

const problemsOf = (result: ReturnType<typeof evaluateSetup>) => (result.kind === 'failed' ? result.problems.map((problem) => problem.kind) : [])

describe('evaluateSetup', () => {
  it('passes a correctly set-up team', () => {
    expect(evaluateSetup(subject(), read(), [])).toEqual({ kind: 'passed', team: 'ENG', warnings: [] })
  })

  it.each([
    ['a missing state', read(STATES.filter((s) => s.name !== 'Revising')), ['state-missing']],
    ['a duplicated state', read([...STATES, state('revising')]), ['state-duplicated']],
    ['a state outside the started group', read(STATES.map((s) => (s.name === 'Revising' ? state('Revising', 'backlog') : s))), ['state-wrong-type']],
    ['a missing label', read(STATES, [label('Port')]), ['label-missing']],
    ['a label that exists only on another team', read(STATES, [label('Port'), label('Needs you', 'team-2')]), ['label-missing']],
    ['a group-only label', read(STATES, [label('Port'), label('Needs you', null, true)]), ['label-is-group']],
    ['states before labels', read(STATES.slice(1), [label('Port')]), ['state-missing', 'label-missing']],
  ] as const)('fails on %s', (_name, input, kinds) => {
    expect(problemsOf(evaluateSetup(subject(), input, []))).toEqual(kinds)
  })

  it('names a missing state in its message', () => {
    const result = evaluateSetup(subject(), read(STATES.filter((s) => s.name !== 'Revising')), [])
    expect(result).toMatchObject({ kind: 'failed', problems: [{ message: 'No state called Revising on team ENG.' }] })
  })

  const FAILURES = [
    ['removed', 'state-missing', (states: typeof STATES, name: string) => states.filter((s) => s.name !== name)],
    ['duplicated with a lower-case copy', 'state-duplicated', (states: typeof STATES, name: string) => [...states, state(name.toLowerCase())]],
    ['moved to backlog', 'state-wrong-type', (states: typeof STATES, name: string) => states.map((s) => (s.name === name ? state(name, 'backlog') : s))],
  ] as const

  it.each(STATES.flatMap((s) => FAILURES.map(([failure, kind, mutate]) => [s.name, failure, kind, mutate] as const)))('fails %s when %s with %s', (name, _failure, kind, mutate) => {
    const result = evaluateSetup(subject(), read(mutate(STATES, name)), [])
    expect(result).toMatchObject({ kind: 'failed', problems: [{ kind, team: 'ENG', name }] })
    expect(result.kind === 'failed' && result.problems).toHaveLength(1)
    expect(result.kind === 'failed' && result.problems[0]?.message).toContain(name)
  })

  it.each(['triage', 'backlog', 'unstarted', 'completed', 'canceled'])('rejects a %s state', (type) => {
    const result = evaluateSetup(subject(), read(STATES.map((s) => (s.name === 'Planning' ? state('Planning', type) : s))), [])
    expect(result).toMatchObject({ kind: 'failed', problems: [{ kind: 'state-wrong-type', name: 'Planning', type }] })
  })

  it.each([
    ['an exact-case duplicate', [state('Planning')], 2],
    ['three copies', [state('Planning'), state('PLANNING')], 3],
  ] as const)('counts %s', (_name, extra, count) => {
    const result = evaluateSetup(subject(), read([...STATES, ...extra]), [])
    expect(result).toMatchObject({ kind: 'failed', problems: [{ kind: 'state-duplicated', name: 'Planning', count }] })
  })

  it('passes with every state and label in upper case', () => {
    const upper = STATES.map((s) => state(s.name.toUpperCase()))
    expect(evaluateSetup(subject(), read(upper, [label('PORT'), label('NEEDS YOU')]), []).kind).toBe('passed')
  })

  describe.each(['Port', 'Needs you'])('the %s label', (name) => {
    const others = (kept: ReturnType<typeof label>[]) => [...LABELS.filter((l) => l.name !== name), ...kept]

    it.each([
      ['missing', [], 'label-missing'],
      ['only on another team', [label(name, 'team-2')], 'label-missing'],
      ['only a group', [label(name, null, true)], 'label-is-group'],
    ] as const)('fails when %s', (_case, kept, kind) => {
      const result = evaluateSetup(subject(), read(STATES, others([...kept])), [])
      expect(result).toMatchObject({ kind: 'failed', problems: [{ kind, team: 'ENG', name }] })
      expect(result.kind === 'failed' && result.problems[0]?.message).toContain(name)
    })

    it.each([
      ['on the team', [label(name, 'team-1')]],
      ['in the workspace', [label(name, null)]],
      ['as a group beside a non-group of the same name', [label(name, null, true), label(name, 'team-1')]],
    ] as const)('passes %s', (_case, kept) => {
      expect(evaluateSetup(subject(), read(STATES, others([...kept])), []).kind).toBe('passed')
    })
  })

  it('passes a workspace label', () => {
    expect(evaluateSetup(subject(), read(STATES, [label('Port'), label('Needs you', null)]), []).kind).toBe('passed')
  })

  it('matches a configured name case-insensitively', () => {
    const renamed = STATES.map((s) => (s.name === 'Reviewing' ? state('in review') : s))
    expect(evaluateSetup(subject({ reviewing: 'In Review' }), read(renamed), []).kind).toBe('passed')
  })

  it('reports no team as a failure', () => {
    expect(problemsOf(evaluateSetup(subject(), { teams: { nodes: [] }, issueLabels: { nodes: [] } }, []))).toEqual(['team-not-found'])
  })

  it('warns on automations that move states, never on merge or an unset state', () => {
    const automation: SetupAutomation = [
      { event: 'start', state: { name: 'In Progress' } },
      { event: 'review', state: { name: 'In Review' } },
      { event: 'merge', state: { name: 'Done' } },
      { event: 'draft', state: null },
    ]
    const result = evaluateSetup(subject(), read(), automation)
    expect(result).toMatchObject({ kind: 'passed', warnings: [{ kind: 'git-automation', event: 'start' }, { kind: 'git-automation', event: 'review' }] })
  })

  it('gives a plain notice when automations could not be read', () => {
    expect(evaluateSetup(subject(), read(), null)).toMatchObject({ warnings: [{ kind: 'git-automation-unknown' }] })
  })
})

const rateLimit = { remaining: null, resetAt: null }
const data = (value: unknown): LinearHttpResult => ({ ok: true, data: value, rateLimit })
const failure = (kind: Extract<LinearHttpResult, { ok: false }>['kind']): LinearHttpResult => ({ ok: false, kind, message: `${kind} message`, resetAt: null })

function ctxWith(replies: LinearHttpResult[]): LinearContext & { clock: { now: () => Date } } {
  return {
    env: { LINEAR_API_KEY: 'key' },
    secrets: { read: () => Promise.resolve({ ok: true, value: null }), canStore: () => null, write: () => Promise.resolve({ ok: true }), remove: () => Promise.resolve({ ok: true }) },
    linearHttp: () => {
      const next = replies.shift()
      if (next === undefined) throw new Error('unscripted')
      return Promise.resolve(next)
    },
    clock: { now: () => new Date('2026-01-01T00:00:00.000Z') },
  }
}

describe('checkLinearSetup', () => {
  it('fails with team-not-found for zero teams', async () => {
    const result = await checkLinearSetup(ctxWith([data({ teams: { nodes: [] }, issueLabels: { nodes: [] } })]), subject())
    expect(result).toMatchObject({ kind: 'failed', problems: [{ kind: 'team-not-found' }] })
  })

  it('names a rejected key', async () => {
    expect(await checkLinearSetup(ctxWith([failure('unauthenticated')]), subject())).toMatchObject({ kind: 'failed', problems: [{ kind: 'key', message: 'unauthenticated message' }] })
  })

  it('is unavailable when the request cannot complete', async () => {
    expect(await checkLinearSetup(ctxWith([failure('timeout')]), subject())).toMatchObject({ kind: 'unavailable' })
  })

  it('never evaluates a partial state list', async () => {
    expect((await checkLinearSetup(ctxWith([data(read(STATES, LABELS, true))]), subject())).kind).toBe('unavailable')
  })

  it('still passes when the automation read fails, with the notice', async () => {
    const result = await checkLinearSetup(ctxWith([data(read()), failure('graphql')]), subject())
    expect(result).toMatchObject({ kind: 'passed', warnings: [{ kind: 'git-automation-unknown' }] })
  })
})
