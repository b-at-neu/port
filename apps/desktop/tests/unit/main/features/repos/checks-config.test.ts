import { describe, expect, it } from 'vitest'
import { mergeChecksConfig } from '@/main/features/repos/checks-config'
import { validateConfig } from '@/main/repos/config/schema'
import type { CheckEntry } from '@/utils/repos'

const LINT: CheckEntry = { run: 'pnpm lint', fix: null }
const LINT_FIXED: CheckEntry = { run: 'pnpm lint', fix: 'pnpm lint --fix' }
const TEST: CheckEntry = { run: 'pnpm test', fix: null }

const configOf = (commands: unknown): string => JSON.stringify({ repo: 'o/a', portVersion: '1.7', commands, branches: { integration: 'dev' } })

describe('mergeChecksConfig', () => {
  it.each([
    ['text that is not JSON', 'nope', [], [LINT], 'unparseable'],
    ['a JSON array', '[]', [], [LINT], 'unparseable'],
    ['integration checks that differ from where the edit began', configOf({ bootstrap: [], checks: [TEST] }), [LINT], [LINT_FIXED], 'stale'],
    ['integration checks that already equal the new ones', configOf({ bootstrap: [], checks: [LINT_FIXED] }), [LINT], [LINT_FIXED], 'stale'],
    ['integration checks equal to the new ones, with the edit from the same', configOf({ bootstrap: [], checks: [LINT_FIXED] }), [LINT_FIXED], [LINT_FIXED], 'already-set'],
    ['commands that is a string', JSON.stringify({ repo: 'o/a', commands: 'pnpm lint' }), [], [LINT], 'invalid'],
  ] as const)('%s gives %s', (_name, configText, from, to, kind) => {
    expect(mergeChecksConfig({ configText, from, to }).kind).toBe(kind)
  })

  it('replaces only commands.checks, keeping key order and a null fix', () => {
    const result = mergeChecksConfig({ configText: configOf({ bootstrap: ['pnpm install'], checks: [LINT], screenshots: null }), from: [LINT], to: [LINT_FIXED, TEST] })
    expect(result.kind).toBe('files')
    const content = result.kind === 'files' ? (result.files[0]?.content ?? '') : ''
    const parsed = JSON.parse(content) as { commands: Record<string, unknown> }
    expect(Object.keys(JSON.parse(content) as object)).toEqual(['repo', 'portVersion', 'commands', 'branches'])
    expect(Object.keys(parsed.commands)).toEqual(['bootstrap', 'checks', 'screenshots'])
    expect(parsed.commands).toEqual({ bootstrap: ['pnpm install'], checks: [LINT_FIXED, TEST], screenshots: null })
    expect(content.endsWith('\n')).toBe(true)
  })

  it('appends commands when the config has none, and the result validates', () => {
    const result = mergeChecksConfig({ configText: JSON.stringify({ repo: 'o/a' }), from: [], to: [LINT] })
    expect(result.kind).toBe('files')
    const content = result.kind === 'files' ? (result.files[0]?.content ?? '') : ''
    expect(Object.keys(JSON.parse(content) as object)).toEqual(['repo', 'commands'])
    expect(validateConfig(JSON.parse(content)).violations.filter((v) => v.path.startsWith('/commands'))).toEqual([])
  })

  it('is not blocked by a violation outside commands', () => {
    const configText = JSON.stringify({ repo: 'o/a', models: { plan: 5 }, commands: { bootstrap: [], checks: [] } })
    expect(mergeChecksConfig({ configText, from: [], to: [LINT] }).kind).toBe('files')
  })
})
