import { describe, expect, it } from 'vitest'
import { appPortVersion, classifyCompatibility, codeConfigVersion, compareVersions, legacyFloor, probePortVersion } from '@/main/repos/config/version'
import type { CompatibilityState, MigrationKey, PortVersion } from '@/utils/repos'

describe('probePortVersion', () => {
  it.each<[string, unknown, PortVersion]>([
    ['absent', { repo: 'o/n' }, '0.0'],
    ['valid', { portVersion: '2.0' }, '2.0'],
    ['newer', { portVersion: '2.3' }, '2.3'],
    ['dev-era 1.7', { portVersion: '1.7' }, '0.0'],
    ['dev-era 1.9', { portVersion: '1.9' }, '0.0'],
    ['patch form', { portVersion: '2.0.2' }, '0.0'],
    ['garbage', { portVersion: 'abc' }, '0.0'],
    ['a number', { portVersion: 1.6 }, '0.0'],
    ['null', null, '0.0'],
    ['a string', 'text', '0.0'],
  ])('%s reads as %s', (_name, value, expected) => {
    expect(probePortVersion(value, '2.0')).toBe(expected)
  })

  it('reads a config below a lower floor as itself', () => {
    expect(probePortVersion({ portVersion: '1.7' }, '0.0')).toBe('1.7')
  })
})

describe('codeConfigVersion', () => {
  const step = (version: MigrationKey, kind: 'additive' | 'breaking') => ({ version, kind })

  it.each<[string, string, readonly { version: MigrationKey; kind: 'additive' | 'breaking' }[], PortVersion]>([
    ['no next', '1.6.3', [step('1.2', 'additive')], '1.6'],
    ['an empty table', '1.6.3', [], '1.6'],
    ['an additive next', '1.6.3', [step('1.2', 'additive'), step('next', 'additive')], '1.7'],
    ['a breaking next', '1.6.3', [step('1.2', 'additive'), step('next', 'breaking')], '2.0'],
    ['both kinds of next', '1.6.3', [step('next', 'additive'), step('next', 'breaking')], '2.0'],
    ['a prerelease suffix', '1.6.4-dev', [step('next', 'breaking')], '2.0'],
  ])('%s on app %s derives %s', (_name, semver, table, expected) => {
    expect(codeConfigVersion(semver, table)).toBe(expected)
  })
})

describe('legacyFloor', () => {
  const step = (version: MigrationKey, kind: 'additive' | 'breaking') => ({ version, kind })

  it.each<[string, readonly { version: MigrationKey; kind: 'additive' | 'breaking' }[], PortVersion]>([
    ['no migrations', [], '0.0'],
    ['only additive ones', [step('1.2', 'additive'), step('next', 'additive')], '0.0'],
    ['a breaking next', [step('next', 'breaking')], '2.0'],
    ['a released breaking one', [step('2.0', 'breaking'), step('2.1', 'additive')], '2.0'],
  ])('%s floors at %s', (_name, table, expected) => {
    expect(legacyFloor('1.6.3', table)).toBe(expected)
  })
})

describe('appPortVersion', () => {
  it.each<[string, PortVersion]>([
    ['1.6.4-dev', '1.6'],
    ['2.0.0', '2.0'],
    ['0.0.0-test', '0.0'],
  ])('%s becomes %s', (semver, expected) => {
    expect(appPortVersion(semver)).toBe(expected)
  })

  it('throws without a leading major.minor', () => {
    expect(() => appPortVersion('dev')).toThrow()
  })
})

describe('compareVersions', () => {
  it.each<[PortVersion, PortVersion, number]>([
    ['1.6', '1.6', 0],
    ['1.5', '1.6', -1],
    ['1.10', '1.6', 4],
    ['2.0', '1.9', 1],
    ['0.9', '1.0', -1],
  ])('%s against %s has sign of %s', (a, b, sign) => {
    expect(Math.sign(compareVersions(a, b))).toBe(Math.sign(sign))
  })
})

describe('classifyCompatibility', () => {
  it.each<[PortVersion, PortVersion, CompatibilityState]>([
    ['2.0', '2.0', 'ready'],
    ['2.0', '2.1', 'upgrade-available'],
    ['0.0', '2.0', 'upgrade-required'],
    ['1.7', '2.0', 'upgrade-required'],
    ['2.0', '3.0', 'upgrade-required'],
    ['2.1', '2.0', 'update-port'],
    ['3.0', '2.0', 'update-port'],
    ['0.0', '0.0', 'upgrade-required'],
  ])('repo %s on app %s is %s', (repo, app, expected) => {
    expect(classifyCompatibility(repo, app)).toBe(expected)
  })
})
