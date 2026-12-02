import { describe, expect, it } from 'vitest'
import { appPortVersion, classifyCompatibility, compareVersions, probePortVersion } from '@/main/repos/config/version'
import type { CompatibilityState, PortVersion } from '@/utils/repos'

describe('probePortVersion', () => {
  it.each<[string, unknown, PortVersion]>([
    ['absent', { repo: 'o/n' }, '0.0'],
    ['valid', { portVersion: '1.6' }, '1.6'],
    ['patch form', { portVersion: '1.6.2' }, '0.0'],
    ['garbage', { portVersion: 'abc' }, '0.0'],
    ['a number', { portVersion: 1.6 }, '0.0'],
    ['null', null, '0.0'],
    ['a string', 'text', '0.0'],
  ])('%s reads as %s', (_name, value, expected) => {
    expect(probePortVersion(value)).toBe(expected)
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
    ['1.6', '1.6', 'ready'],
    ['1.4', '1.6', 'upgrade-available'],
    ['0.0', '1.6', 'upgrade-required'],
    ['0.0', '0.3', 'upgrade-required'],
    ['1.9', '2.3', 'upgrade-required'],
    ['1.7', '1.6', 'update-port'],
    ['2.0', '1.6', 'update-port'],
    ['0.0', '0.0', 'upgrade-required'],
  ])('repo %s on app %s is %s', (repo, app, expected) => {
    expect(classifyCompatibility(repo, app)).toBe(expected)
  })
})
