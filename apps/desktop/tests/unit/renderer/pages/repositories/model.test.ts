import { describe, expect, it } from 'vitest'
import { checksSave, closesChecksEditor, repositoriesDependency, startChecksEdit } from '@/renderer/pages/repositories/model'
import { readinessOf } from '@/renderer/components/readiness'
import type { QueryLike } from '@/renderer/components/readiness'
import type { ProposeChecksResult } from '@/types/checks-proposal'
import type { ReposListResponse } from '@/types/ipc'
import type { CheckEntry } from '@/utils/repos'

const FROM: readonly CheckEntry[] = [
  { run: 'pnpm lint', fix: null },
  { run: 'pnpm test', fix: 'pnpm test --fix' },
]

describe('checksSave', () => {
  it.each<readonly [string, ReturnType<typeof startChecksEdit>['draft'], 'blank-run' | 'unchanged' | null, readonly number[], readonly CheckEntry[] | null]>([
    ['an untouched draft', startChecksEdit(FROM).draft, 'unchanged', [], null],
    ['a blank run, even with a fix', [{ run: ' ', fix: 'pnpm lint --fix' }, { run: 'pnpm test', fix: 'pnpm test --fix' }], 'blank-run', [0], null],
    ['an added fix', [{ run: 'pnpm lint', fix: '  pnpm lint --fix ' }, { run: 'pnpm test', fix: 'pnpm test --fix' }], null, [], [{ run: 'pnpm lint', fix: 'pnpm lint --fix' }, FROM[1] as CheckEntry]],
    ['a whitespace fix that trims to the original', [{ run: 'pnpm lint', fix: '   ' }, { run: 'pnpm test', fix: 'pnpm test --fix' }], 'unchanged', [], null],
    ['every check removed', [], null, [], []],
  ])('%s', (_name, draft, blocked, invalidRows, to) => {
    const result = checksSave({ from: FROM, draft })
    expect(result.blocked).toBe(blocked)
    expect(result.invalidRows).toEqual(invalidRows)
    if (to !== null) expect(result.to).toEqual(to)
  })
})

describe('closesChecksEditor', () => {
  it.each<readonly [ProposeChecksResult, boolean]>([
    [{ ok: true, kind: 'proposed', number: 1, url: 'u' }, true],
    [{ ok: true, kind: 'already-proposed', number: 1, url: 'u' }, true],
    [{ ok: true, kind: 'already-set', integration: 'dev' }, true],
    [{ ok: false, kind: 'stale', integration: 'dev' }, false],
    [{ ok: false, kind: 'unparseable', integration: 'dev' }, false],
    [{ ok: false, kind: 'invalid', message: 'm' }, false],
    [{ ok: false, kind: 'failed', step: 'pr', message: 'm' }, false],
  ])('%j', (result, closes) => {
    expect(closesChecksEditor(result)).toBe(closes)
  })
})

describe('repositoriesDependency', () => {
  it.each<readonly [string, QueryLike<ReposListResponse>, 'loading' | 'error' | 'ready']>([
    ['pending', { data: undefined, status: 'pending' }, 'loading'],
    ['rejected', { data: undefined, status: 'error', error: { message: 'nope' } }, 'error'],
    ['an unreadable registry', { data: { ok: false, kind: 'registry-unreadable', message: 'nope' }, status: 'success' }, 'error'],
    ['an empty registry', { data: { ok: true, repositories: [] }, status: 'success' }, 'ready'],
  ])('%s', (_name, query, kind) => {
    expect(readinessOf([repositoriesDependency(query)], false).kind).toBe(kind)
  })
})
