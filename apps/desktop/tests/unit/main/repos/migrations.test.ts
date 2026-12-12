import { describe, expect, it } from 'vitest'
import { MIGRATIONS, migrationTableViolations, pendingMigrations } from '@/main/repos/config/migrations'
import type { Migration } from '@/main/repos/config/migrations'
import { appPortVersion, codeConfigVersion } from '@/main/repos/config/version'
import type { PortVersion } from '@/utils/repos'
import pkg from '../../../../package.json'

type Step = Pick<Migration, 'version' | 'kind'>

const step = (version: Migration['version'], kind: Migration['kind'] = 'additive'): Step => ({ version, kind })

describe('migrationTableViolations', () => {
  it.each<[string, readonly Step[], readonly string[]]>([
    ['a clean table', [step('1.2'), step('1.5'), step('1.6')], []],
    ['a breaking major', [step('1.0', 'breaking'), step('1.2')], []],
    ['a key above the app', [step('1.2'), step('1.7')], ['above-app']],
    ['a breaking minor', [step('1.2', 'breaking')], ['breaking-on-minor']],
    ['a descending key', [step('1.4'), step('1.2')], ['out-of-order']],
    ['a duplicate key', [step('1.2'), step('1.2')], ['out-of-order']],
    ['a breaking next', [step('1.2'), step('next', 'breaking')], []],
    ['one next per kind', [step('1.2'), step('next', 'additive'), step('next', 'breaking')], []],
    ['a duplicate next', [step('next', 'breaking'), step('next', 'breaking')], ['duplicate-next']],
    ['a key after next', [step('next', 'breaking'), step('1.2')], ['next-not-last']],
  ])('%s trips %j', (_name, table, rules) => {
    expect(migrationTableViolations(table, '1.6').map((violation) => violation.rule)).toEqual(rules)
  })
})

describe('pendingMigrations', () => {
  const table = [step('1.2'), step('1.4'), step('1.6')]
  const withNext = [...table, step('next', 'breaking')]

  it.each<[string, readonly Step[], PortVersion, PortVersion, readonly string[]]>([
    ['from is excluded, to is included', table, '1.2', '1.6', ['1.4', '1.6']],
    ['everything from legacy', table, '0.0', '1.6', ['1.2', '1.4', '1.6']],
    ['equal versions', table, '1.4', '1.4', []],
    ['to below a key', table, '1.2', '1.3', []],
    ['next is above every released key', withNext, '1.6', '2.0', ['next']],
    ['next follows the released keys from legacy', withNext, '0.0', '2.0', ['1.2', '1.4', '1.6', 'next']],
    ['next is not pending at the version it resolves to', withNext, '2.0', '2.0', []],
  ])('%s', (_name, steps, from, to, versions) => {
    expect(pendingMigrations(steps, from, to).map((migration) => migration.version)).toEqual(versions)
  })
})

describe('shipped migration table', () => {
  it('parses the app version', () => {
    expect(appPortVersion(pkg.version)).toMatch(/^\d+\.\d+$/)
  })

  it('is the single breaking legacy migration, unreleased', () => {
    expect(MIGRATIONS).toHaveLength(1)
    expect(MIGRATIONS[0]).toMatchObject({ version: 'next', kind: 'breaking' })
    expect(migrationTableViolations(MIGRATIONS, appPortVersion(pkg.version))).toEqual([])
  })

  it('derives the config version one major past the app', () => {
    expect(codeConfigVersion('1.6.3', MIGRATIONS)).toBe('2.0')
  })
})
