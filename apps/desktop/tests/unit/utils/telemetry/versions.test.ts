import { describe, expect, it } from 'vitest'
import { portPluginVersion, versionIn } from '@/utils/telemetry/versions'

describe('versionIn', () => {
  it.each([
    ['claude', '2.1.335 (Claude Code)', '2.1.335'],
    ['gh', 'gh version 2.63.0 (2024-11-27)\nhttps://github.com/cli/cli/releases/tag/v2.63.0', '2.63.0'],
    ['windows git', 'git version 2.47.1.windows.1', '2.47.1'],
    ['a prerelease', '3.0.0-beta.2', '3.0.0-beta.2'],
    ['empty output', '', null],
    ['garbage', 'garbage', null],
    ['an over-long prerelease', `1.0.0-${'a'.repeat(40)}`, null],
  ])('reads %s', (_name, text, expected) => {
    expect(versionIn(text)).toBe(expected)
  })
})

describe('portPluginVersion', () => {
  const entry = (id: string, version: unknown) => ({ id, version })

  it.each([
    ['a port@port entry', JSON.stringify([entry('other@x', '9.9.9'), entry('port@port', '2.0.1')]), '2.0.1'],
    ['no port entry', JSON.stringify([entry('other@x', '1.0.0')]), null],
    ['a port entry from another marketplace', JSON.stringify([entry('port@other', '1.0.0')]), null],
    ['non-JSON', 'not json', null],
    ['a non-semver version', JSON.stringify([entry('port@port', 'latest')]), null],
    ['a missing version', JSON.stringify([{ id: 'port@port' }]), null],
    ['the installed shape', JSON.stringify({ installed: [entry('port@port', '2.0.1')], available: [] }), '2.0.1'],
    ['an unrelated object', JSON.stringify({ foo: 1 }), null],
  ])('reads %s', (_name, stdout, expected) => {
    expect(portPluginVersion(stdout)).toBe(expected)
  })
})
