import { describe, expect, it } from 'vitest'
import { MIGRATIONS, migrationTableViolations, pendingMigrations } from '@/main/repos/config/migrations'
import type { Migration } from '@/main/repos/config/migrations'
import MIGRATION_KEYS from '@/main/repos/config/migration-keys.json'
import { appPortVersion } from '@/main/repos/config/version'
import pkg from '../../../../package.json'

type Step = Pick<Migration, 'version' | 'kind'>

const step = (version: Migration['version'], kind: Migration['kind'] = 'additive'): Step => ({ version, kind })

describe('MIGRATION_KEYS', () => {
  it("mirrors the migration table's version and kind", () => {
    expect(MIGRATIONS.map(({ version, kind }) => ({ version, kind }))).toEqual(MIGRATION_KEYS)
  })
})

describe('migrationTableViolations', () => {
  it.each<[string, readonly Step[], readonly string[]]>([
    ['a clean table', [step('1.2'), step('1.5'), step('1.6')], []],
    ['a breaking major', [step('1.0', 'breaking'), step('1.2')], []],
    ['a key above the app', [step('1.2'), step('1.7')], ['above-app']],
    ['a breaking minor', [step('1.2', 'breaking')], ['breaking-on-minor']],
    ['a descending key', [step('1.4'), step('1.2')], ['out-of-order']],
    ['a duplicate key', [step('1.2'), step('1.2')], ['out-of-order']],
  ])('%s trips %j', (_name, table, rules) => {
    expect(migrationTableViolations(table, '1.6').map((violation) => violation.rule)).toEqual(rules)
  })
})

describe('pendingMigrations', () => {
  const table = [step('1.2'), step('1.4'), step('1.6')]

  it.each<[string, Migration['version'], Migration['version'], readonly string[]]>([
    ['from is excluded, to is included', '1.2', '1.6', ['1.4', '1.6']],
    ['everything from legacy', '0.0', '1.6', ['1.2', '1.4', '1.6']],
    ['equal versions', '1.4', '1.4', []],
    ['to below a key', '1.2', '1.3', []],
  ])('%s', (_name, from, to, versions) => {
    expect(pendingMigrations(table, from, to).map((migration) => migration.version)).toEqual(versions)
  })
})

describe('shipped migration table', () => {
  it('parses the app version', () => {
    expect(appPortVersion(pkg.version)).toMatch(/^\d+\.\d+$/)
  })

  it('is the single legacy → 2.0 migration', () => {
    expect(MIGRATIONS).toHaveLength(1)
    expect(migrationTableViolations(MIGRATIONS, '2.0')).toEqual([])
  })
})
