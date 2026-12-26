import { describe, expect, it } from 'vitest'
import { parseGhExtensions, parseGhVersion, readGhStackExtension } from '@/main/features/gh/resolve'
import type { CommandResult } from '@/types/platform'

const NOW = new Date('2026-01-01T00:00:00.000Z')

const PARSE_CASES: readonly { readonly name: string; readonly stdout: string; readonly expected: boolean }[] = [
  { name: 'present', stdout: 'gh stack\tgithub/gh-stack\tv0.3.0\n', expected: true },
  { name: 'present among others, any case', stdout: 'gh dash\tdlvhdr/gh-dash\tv4\ngh stack\tGitHub/GH-Stack\tv0.3.0\n', expected: true },
  { name: 'absent', stdout: 'gh dash\tdlvhdr/gh-dash\tv4\n', expected: false },
  { name: "another publisher's stack", stdout: 'gh stack\tsomeone/gh-stack\tv1\n', expected: false },
  { name: 'empty', stdout: '', expected: false },
]

describe('parseGhVersion', () => {
  it.each([
    { name: 'standard output', stdout: 'gh version 2.40.1 (2024-01-15)\nhttps://github.com/cli/cli/releases/tag/v2.40.1\n', expected: '2.40.1' },
    { name: 'version on first line only', stdout: 'gh version 1.0.0 (2021-01-01)\n', expected: '1.0.0' },
    { name: 'empty stdout', stdout: '', expected: null },
    { name: 'no version line', stdout: 'something else\n', expected: null },
  ] as const)('$name', ({ stdout, expected }) => {
    expect(parseGhVersion(stdout)).toBe(expected)
  })
})

describe('parseGhExtensions', () => {
  it.each(PARSE_CASES)('$name', ({ stdout, expected }) => {
    expect(parseGhExtensions(stdout)).toBe(expected)
  })
})

const READ_CASES: readonly { readonly name: string; readonly result: CommandResult; readonly kind: string }[] = [
  { name: 'ok with the extension', result: { ok: true, stdout: 'gh stack\tgithub/gh-stack\tv0.3.0\n', stderr: '' }, kind: 'installed' },
  { name: 'ok without it', result: { ok: true, stdout: '', stderr: '' }, kind: 'missing' },
  { name: 'not-found', result: { ok: false, kind: 'not-found', command: 'gh', searched: [] }, kind: 'gh-missing' },
  { name: 'nonzero', result: { ok: false, kind: 'nonzero', code: 1, stdout: '', stderr: 'boom\n' }, kind: 'unknown' },
  { name: 'timeout', result: { ok: false, kind: 'timeout', timeoutMs: 8000, stderr: '' }, kind: 'unknown' },
]

describe('readGhStackExtension', () => {
  it.each(READ_CASES)('$name', async ({ result, kind }) => {
    const read = await readGhStackExtension({ run: () => Promise.resolve(result), clock: { now: () => NOW } })
    expect(read.kind).toBe(kind)
  })

  it('reports trimmed stderr for a nonzero exit, with a fallback when empty', async () => {
    const clock = { now: () => NOW }
    const loud = await readGhStackExtension({ run: () => Promise.resolve({ ok: false, kind: 'nonzero', code: 1, stdout: '', stderr: 'boom\n' }), clock })
    const quiet = await readGhStackExtension({ run: () => Promise.resolve({ ok: false, kind: 'nonzero', code: 1, stdout: '', stderr: '' }), clock })
    expect(loud).toMatchObject({ message: 'boom' })
    expect(quiet).toMatchObject({ message: 'gh extension list failed' })
  })
})
