import { describe, expect, it } from 'vitest'
import { buildAdoptionFiles, labelsToCreate } from '@/main/repos/adopt/build'
import type { AdoptForm } from '@/utils/adoption'
import { resolveDisplayVocabulary } from '@/utils/labels/display'

const form: AdoptForm = {
  repo: 'acme/widgets',
  tracker: 'github',
  ticketPrefix: null,
  integration: 'dev',
  production: 'main',
  packageManager: 'pnpm',
  bootstrap: ['pnpm install'],
  checks: [{ run: 'pnpm test', fix: null }],
  modules: { approvalGate: true, release: true, scope: true },
}

const build = (overrides: Partial<AdoptForm>, texts: Record<string, string | null> = {}) =>
  buildAdoptionFiles({ form: { ...form, ...overrides }, texts, appVersion: '1.6.4', releaseRepo: 'octo/port' })

const pathsOf = (result: ReturnType<typeof build>): string[] => (result.ok ? result.files.map((file) => file.path) : [])

describe('buildAdoptionFiles', () => {
  it.each([
    ['the gate on', true, 5],
    ['the gate off', false, 4],
  ])('builds every file with %s', (_name, approvalGate, count) => {
    const result = build({ modules: { ...form.modules, approvalGate } })
    expect(pathsOf(result)).toHaveLength(count)
    expect(pathsOf(result).includes('.github/workflows/approval-check.yml')).toBe(approvalGate)
  })

  it('leaves out a file whose builder says none', () => {
    const first = build({})
    const texts = Object.fromEntries((first.ok ? first.files : []).map((file) => [file.path, file.content]))
    expect(pathsOf(build({}, texts))).toEqual(['.claude/port.config.json'])
  })

  it.each([
    ['a mixed-ending .gitignore', { '.gitignore': 'a\r\nb\n' }, '.gitignore'],
    ['an invalid settings.json', { '.claude/settings.json': '[1' }, 'settings.json'],
  ])('refuses %s', (_name, texts, mention) => {
    const result = build({}, texts)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.reason).toContain(mention)
  })

  it('names the Linear vocabulary with capitals', () => {
    const result = build({ tracker: 'linear', ticketPrefix: 'GAD' })
    expect(result.ok && result.vocabulary.labels.map((label) => label.name)).toContain('Planning')
  })
})

describe('labelsToCreate', () => {
  it('maps missing names to default colours in vocabulary order, ignoring case', () => {
    const vocabulary = resolveDisplayVocabulary({ tracker: 'linear' })
    const specs = labelsToCreate(vocabulary, ['planning', 'Port'])
    expect(specs.map((spec) => spec.name)).toEqual(vocabulary.labels.map((label) => label.name).filter((name) => ['planning', 'port'].includes(name.toLowerCase())))
    expect(specs.every((spec) => /^[0-9A-F]{6}$/.test(spec.color) && spec.description !== '')).toBe(true)
  })

  it('creates nothing for a name the vocabulary does not know', () => {
    expect(labelsToCreate(resolveDisplayVocabulary({}), ['nonsense'])).toEqual([])
  })
})
