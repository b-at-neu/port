import { describe, expect, it } from 'vitest'
import { confirmModel, draftOf, formOf, packageManagerOf, withSetup } from '@/renderer/pages/repositories/adopt/model'
import type { AdoptDraft } from '@/renderer/pages/repositories/adopt/model'
import type { AdoptPrefill } from '@/types/adoption'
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

const draft = draftOf(twoBranch)

describe('draftOf', () => {
  it.each([
    ['two branches', twoBranch, 'two', 'main'],
    ['one branch', oneBranch, 'one', ''],
  ] as const)('%s', (_name, prefill, setup, production) => {
    const result = draftOf(prefill)
    expect(result.setup).toBe(setup)
    expect(result.production).toBe(production)
    expect(result.install).toBe('pnpm install')
    expect(result.checks).toEqual(['pnpm lint', 'pnpm test'])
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
    ['a blank check', { ...draft, checks: ['pnpm lint', ' '] }, twoBranch, 'checks', 'blank-check'],
  ] as const satisfies readonly (readonly [string, AdoptDraft, AdoptPrefill, string, string])[])('%s is a problem', (_name, input, prefill, field, key) => {
    const outcome = formOf(input, prefill)
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.problems[field]).toBe(key)
  })

  it('names the blank check rows', () => {
    const outcome = formOf({ ...draft, checks: ['', 'pnpm test', ''] }, twoBranch)
    expect(outcome.ok === false && outcome.checkRows).toEqual([0, 2])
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
    const model = confirmModel(labels)
    expect(model.labels.kind).toBe(kind)
    expect(model.confirm).toBe(confirm)
  })
})
