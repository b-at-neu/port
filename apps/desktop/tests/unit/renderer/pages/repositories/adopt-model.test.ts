import { describe, expect, it } from 'vitest'
import { confirmModel, draftOf, formOf, linearGate, linearPlan, packageManagerOf, teamOf, withSetup } from '@/renderer/pages/repositories/adopt/model'
import type { AdoptDraft } from '@/renderer/pages/repositories/adopt/model'
import type { AdoptPrefill } from '@/types/adoption'
import type { LinearSetupResult } from '@/types/linear'
import { adoptFormSchema } from '@/utils/adoption'

const twoBranch: AdoptPrefill = {
  repo: 'acme/gizmos',
  tracker: 'github',
  ticketPrefix: null,
  integration: 'dev',
  production: 'main',
  packageManager: 'pnpm',
  bootstrap: ['pnpm install'],
  checks: [
    { run: 'pnpm lint', fix: null },
    { run: 'pnpm test', fix: null },
  ],
  modules: { approvalGate: true, release: true, scope: true },
}

const oneBranch: AdoptPrefill = { ...twoBranch, production: null }

const draft = draftOf(twoBranch, null)

describe('draftOf', () => {
  it.each([
    ['two branches', twoBranch, 'two', 'main'],
    ['one branch', oneBranch, 'one', ''],
  ] as const)('%s', (_name, prefill, setup, production) => {
    const result = draftOf(prefill, null)
    expect(result.setup).toBe(setup)
    expect(result.production).toBe(production)
    expect(result.install).toBe('pnpm install')
    expect(result.checks).toEqual([
      { run: 'pnpm lint', fix: '' },
      { run: 'pnpm test', fix: '' },
    ])
  })

  it('keeps a prefilled fix', () => {
    const result = draftOf({ ...twoBranch, checks: [{ run: 'pnpm lint', fix: 'pnpm lint --fix' }] }, null)
    expect(result.checks).toEqual([{ run: 'pnpm lint', fix: 'pnpm lint --fix' }])
  })
})

describe('withSetup', () => {
  it('turns release off for one branch and restores the release branch text on the way back', () => {
    const one = withSetup(draft, 'one')
    expect(one.modules.release).toBe(false)
    expect(one.production).toBe('main')
    expect(withSetup(one, 'two').production).toBe('main')
  })
})

describe('packageManagerOf', () => {
  it.each([
    ['pnpm install', [], 'pnpm'],
    ['', ['npm test'], 'npm'],
    ['make deps', ['make lint'], null],
    ['./bootstrap.sh', [], null],
  ] as const)('%j with checks %j gives %j', (install, checks, expected) => {
    expect(packageManagerOf(install, checks)).toBe(expected)
  })
})

describe('formOf', () => {
  it('builds a form the schema accepts', () => {
    const outcome = formOf(draft, twoBranch)
    expect(outcome.ok).toBe(true)
    if (outcome.ok) expect(adoptFormSchema.parse(outcome.form)).toEqual(outcome.form)
  })

  it.each([
    ['no GitHub origin', draft, { ...twoBranch, repo: null }, 'repo', 'no-github-origin'],
    ['a blank merge branch', { ...draft, integration: ' ' }, twoBranch, 'integration', 'blank-integration'],
    ['an unsafe merge branch', { ...draft, integration: 'my branch' }, twoBranch, 'integration', 'unsafe-branch'],
    ['a blank release branch', { ...draft, production: '' }, twoBranch, 'production', 'blank-production'],
    ['an unsafe release branch', { ...draft, production: 'a b' }, twoBranch, 'production', 'unsafe-branch'],
    ['the same branch twice', { ...draft, production: 'dev' }, twoBranch, 'production', 'same-branch'],
    ['a blank check', { ...draft, checks: [{ run: 'pnpm lint', fix: '' }, { run: ' ', fix: '' }] }, twoBranch, 'checks', 'blank-check'],
    ['a check with only a fix', { ...draft, checks: [{ run: '', fix: 'pnpm lint --fix' }] }, twoBranch, 'checks', 'blank-check'],
  ] as const satisfies readonly (readonly [string, AdoptDraft, AdoptPrefill, string, string])[])('%s is a problem', (_name, input, prefill, field, key) => {
    const outcome = formOf(input, prefill)
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.problems[field]).toBe(key)
  })

  it('names the blank check rows', () => {
    const outcome = formOf({ ...draft, checks: [{ run: '', fix: '' }, { run: 'pnpm test', fix: '' }, { run: '', fix: 'x' }] }, twoBranch)
    expect(outcome.ok === false && outcome.checkRows).toEqual([0, 2])
  })

  it.each([
    ['a blank fix', [{ run: 'pnpm lint', fix: '  ' }], [{ run: 'pnpm lint', fix: null }]],
    ['a padded fix', [{ run: 'pnpm lint', fix: '  pnpm lint --fix ' }], [{ run: 'pnpm lint', fix: 'pnpm lint --fix' }]],
    [
      'the acceptance pair',
      [
        { run: 'pnpm lint', fix: 'pnpm lint --fix' },
        { run: 'pnpm typecheck', fix: '' },
      ],
      [
        { run: 'pnpm lint', fix: 'pnpm lint --fix' },
        { run: 'pnpm typecheck', fix: null },
      ],
    ],
  ] as const)('writes %s as trimmed config entries', (_name, checks, expected) => {
    const outcome = formOf({ ...draft, checks }, twoBranch)
    expect(outcome.ok && outcome.form.checks).toEqual(expected)
    if (outcome.ok) expect(adoptFormSchema.parse(outcome.form)).toEqual(outcome.form)
  })

  it('ignores the release branch text under one branch', () => {
    const outcome = formOf(withSetup({ ...draft, production: '' }, 'one'), twoBranch)
    expect(outcome.ok && outcome.form.production).toBeNull()
  })

  it('gives no bootstrap for a blank install', () => {
    const outcome = formOf({ ...draft, install: ' ' }, twoBranch)
    expect(outcome.ok && outcome.form.bootstrap).toEqual([])
  })
})

describe('confirmModel', () => {
  it.each([
    ['labels missing', { existing: ['a'], missing: ['b', 'c'] }, 'create', 'create-and-open'],
    ['nothing missing', { existing: ['a'], missing: [] }, 'none', 'open'],
    ['GitHub unreadable', null, 'unknown', 'create-and-open'],
  ] as const)('%s', (_name, labels, kind, confirm) => {
    const model = confirmModel(labels, 'github')
    expect(model.labels.kind).toBe(kind)
    expect(model.confirm).toBe(confirm)
  })

  it('names missing labels in Linear casing and confirms with the Linear action', () => {
    const model = confirmModel({ existing: [], missing: ['planning'] }, 'linear')
    expect(model.labels).toEqual({ kind: 'create', names: ['Planning'] })
    expect(model.confirm).toBe('linear')
  })
})

describe('Linear drafts', () => {
  const linearDraft: AdoptDraft = { ...draft, tracker: 'linear', team: 'ENG' }

  it('starts on Linear with a seed team, else on the repository tracker', () => {
    expect(draftOf(twoBranch, 'GAD')).toMatchObject({ tracker: 'linear', team: 'GAD' })
    expect(draftOf(twoBranch, null)).toMatchObject({ tracker: 'github', team: null })
  })

  it('needs a team for Linear and writes it as the ticket prefix', () => {
    const missing = formOf({ ...linearDraft, team: null }, twoBranch)
    expect(!missing.ok && missing.problems.team).toBe('no-team')
    const outcome = formOf(linearDraft, twoBranch)
    expect(outcome.ok && outcome.form).toMatchObject({ tracker: 'linear', ticketPrefix: 'ENG' })
  })

  it('ignores a stale team on GitHub', () => {
    const outcome = formOf({ ...linearDraft, tracker: 'github' }, twoBranch)
    expect(outcome.ok && outcome.form).toMatchObject({ tracker: 'github', ticketPrefix: null })
  })

  it.each([
    ['an explicit team', 'ENG', [{ key: 'A' }, { key: 'B' }], 'ENG'],
    ['the only team', null, [{ key: 'A' }], 'A'],
    ['none of two', null, [{ key: 'A' }, { key: 'B' }], null],
  ] as const)('teamOf picks %s', (_name, team, teams, expected) => {
    expect(teamOf({ team }, teams)).toBe(expected)
  })
})

const stamp = { team: 'GAD', checkedAt: '2026-01-01T00:00:00Z' }
const problem = (kind: 'key' | 'team-not-found' | 'state-wrong-type' | 'state-missing' | 'label-missing', name = 'Revising') => ({ team: 'GAD', message: kind, kind, name, type: 'x' }) as never
const failed = (...problems: unknown[]): LinearSetupResult => ({ ...stamp, kind: 'failed', problems: problems as never, warnings: [] })

describe('linearGate', () => {
  const ready = { ok: true, result: { ...stamp, kind: 'passed', warnings: [] } } as const
  const reply = (result: LinearSetupResult) => ({ ok: true, result }) as const

  it.each([
    ['no key', { keyResolves: false, team: 'GAD', reply: ready }, 'no-key'],
    ['no team', { keyResolves: true, team: null, reply: ready }, 'no-team'],
    ['a check still loading', { keyResolves: true, team: 'GAD', reply: undefined }, 'checking'],
    ['a refused reply', { keyResolves: true, team: 'GAD', reply: { ok: false, kind: 'not-ready', message: '' } }, 'unreachable'],
    ['an unavailable check', { keyResolves: true, team: 'GAD', reply: reply({ ...stamp, kind: 'unavailable', message: 'down' }) }, 'unreachable'],
    ['a key problem', { keyResolves: true, team: 'GAD', reply: reply(failed(problem('key'))) }, 'unreachable'],
    ['a missing team', { keyResolves: true, team: 'GAD', reply: reply(failed(problem('team-not-found'))) }, 'unreachable'],
  ] as const)('%s blocks', (_name, input, reason) => {
    expect(linearGate(input as never)).toEqual({ kind: 'blocked', reason })
  })

  it.each([
    ['a pass', ready],
    ['only a wrong-type state', reply(failed(problem('state-wrong-type')))],
    ['only missing names', reply(failed(problem('state-missing'), problem('label-missing', 'Port')))],
  ] as const)('%s is ready', (_name, input) => {
    expect(linearGate({ keyResolves: true, team: 'GAD', reply: input })).toEqual({ kind: 'ready' })
  })
})

describe('linearPlan', () => {
  it('splits the missing names from the ones already there', () => {
    const plan = linearPlan(failed(problem('state-missing'), problem('label-missing', 'Port')))
    expect(plan?.create).toEqual({ states: ['Revising'], labels: ['Port'] })
    expect(plan?.existing).not.toContain('Revising')
    expect(plan?.existing).not.toContain('Port')
    expect(plan?.existing).toContain('Planning')
  })

  it('has no plan for an unavailable check', () => {
    expect(linearPlan({ ...stamp, kind: 'unavailable', message: 'down' })).toBeNull()
    expect(linearPlan(undefined)).toBeNull()
  })
})
