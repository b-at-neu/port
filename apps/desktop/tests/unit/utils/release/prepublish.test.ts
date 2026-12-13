import { describe, expect, it } from 'vitest'
import type { PrePublishReport } from '@/types/release'
import { describePrePublishFailure, evaluatePrePublish, type FileRead } from '@/utils/release/prepublish'

const ok = (text: string): FileRead => ({ ok: true, text })
const missing: FileRead = { ok: false, message: 'Not Found', missing: true }
const broken: FileRead = { ok: false, message: 'HTTP 500', missing: false }
const pkg = (version: string): FileRead => ok(JSON.stringify({ version }))
const pinned = (ref: string): FileRead => ok(JSON.stringify({ plugins: [{ name: 'port', source: { source: 'git-subdir', ref } }] }))

const PACKAGE = { versionSource: 'package', versionFiles: ['package.json'], versionCommand: null } as const
const failed = (...failures: Extract<PrePublishReport, { kind: 'failed' }>['failures'][number][]): PrePublishReport => ({ kind: 'failed', commit: 'abc', failures })

const CASES: readonly { name: string; config: Parameters<typeof evaluatePrePublish>[0]['config']; file: FileRead; marketplace: FileRead; expected: PrePublishReport }[] = [
  { name: 'passes when files and marketplace carry the version', config: PACKAGE, file: pkg('1.4.0'), marketplace: pinned('v1.4.0'), expected: { kind: 'passed' } },
  { name: 'skips version files for a tags source', config: { ...PACKAGE, versionSource: 'tags' }, file: pkg('1.3.0'), marketplace: missing, expected: { kind: 'passed' } },
  { name: 'fails a version mismatch', config: PACKAGE, file: pkg('1.3.0'), marketplace: missing, expected: failed({ kind: 'version-mismatch', path: 'package.json', found: '1.3.0' }) },
  { name: 'fails a file with no version', config: PACKAGE, file: ok('{}'), marketplace: missing, expected: failed({ kind: 'no-version', path: 'package.json' }) },
  { name: 'fails an unreadable version file', config: PACKAGE, file: broken, marketplace: missing, expected: failed({ kind: 'unreadable', path: 'package.json', message: 'HTTP 500' }) },
  { name: 'fails a missing version file', config: PACKAGE, file: missing, marketplace: missing, expected: failed({ kind: 'unreadable', path: 'package.json', message: 'Not Found' }) },
  { name: 'skips an unsupported format when a version command owns it', config: { ...PACKAGE, versionFiles: ['build.gradle'], versionCommand: 'make bump' }, file: ok('version = 1.3.0'), marketplace: missing, expected: { kind: 'passed' } },
  { name: 'still fails a supported file that mismatches under a version command', config: { ...PACKAGE, versionCommand: 'make bump' }, file: pkg('1.3.0'), marketplace: missing, expected: failed({ kind: 'version-mismatch', path: 'package.json', found: '1.3.0' }) },
  { name: 'passes an absent marketplace', config: PACKAGE, file: pkg('1.4.0'), marketplace: missing, expected: { kind: 'passed' } },
  { name: 'passes a marketplace with no tag pin', config: PACKAGE, file: pkg('1.4.0'), marketplace: pinned('main'), expected: { kind: 'passed' } },
  { name: 'fails invalid marketplace JSON', config: PACKAGE, file: pkg('1.4.0'), marketplace: ok('{'), expected: failed({ kind: 'marketplace-invalid', path: '.claude-plugin/marketplace.json' }) },
  { name: 'fails an unreadable marketplace', config: PACKAGE, file: pkg('1.4.0'), marketplace: broken, expected: failed({ kind: 'unreadable', path: '.claude-plugin/marketplace.json', message: 'HTTP 500' }) },
  { name: 'fails a pinned marketplace mismatch', config: PACKAGE, file: pkg('1.4.0'), marketplace: pinned('v1.3.0'), expected: failed({ kind: 'marketplace-mismatch', path: '.claude-plugin/marketplace.json', plugin: 'port', found: 'v1.3.0' }) },
]

describe('evaluatePrePublish', () => {
  it.each(CASES)('$name', ({ config, file, marketplace, expected }) => {
    const report = evaluatePrePublish({ version: '1.4.0', commit: 'abc', config, versionFiles: config.versionFiles.map((path) => ({ path, read: file })), marketplace })
    expect(report).toEqual(expected)
  })
})

describe('describePrePublishFailure', () => {
  it('names the file, what it carries and the version expected', () => {
    expect(describePrePublishFailure({ kind: 'version-mismatch', path: 'package.json', found: '1.3.0' }, '1.4.0')).toBe('package.json carries 1.3.0, not 1.4.0.')
    expect(describePrePublishFailure({ kind: 'marketplace-mismatch', path: 'm.json', plugin: 'port', found: 'v1.3.0' }, '1.4.0')).toBe('m.json pins port to v1.3.0, not v1.4.0.')
  })
})
