import { describe, expect, it } from 'vitest'
import { MIGRATIONS, migrationTableViolations } from '@/main/repos/config/migrations'
import type { Migration } from '@/main/repos/config/migrations'
import { appPortVersion } from '@/main/repos/config/version'
import pkg from '../../../../package.json'

const step = (version: Migration['version'], kind: Migration['kind'] = 'additive'): Migration => ({ version, kind, summary: 'x' })

describe('migrationTableViolations', () => {
  it.each<[string, readonly Migration[], readonly string[]]>([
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

describe('shipped migration table', () => {
  it('parses the app version', () => {
    expect(appPortVersion(pkg.version)).toMatch(/^\d+\.\d+$/)
  })

  it('has no key above the shipped app version', () => {
    expect(migrationTableViolations(MIGRATIONS, appPortVersion(pkg.version))).toEqual([])
  })
})
