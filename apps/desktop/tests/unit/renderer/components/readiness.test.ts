import { describe, expect, it } from 'vitest'
import { READ_FAILED, READ_TIMED_OUT, READ_TIMEOUT_MS, okDependency, optionalDependency, pageStateOf, queryDependency, readinessOf, reposListDependency, snapshotDependency } from '@/renderer/components/readiness'
import type { Dependency } from '@/renderer/components/readiness'
import type { BoardSnapshot, SnapshotRead } from '@/types/board'
import type { ReposListResponse } from '@/types/ipc'
import { boardSnapshot } from '../../../support/board-snapshot'

const pending: Dependency = { kind: 'pending' }
const settled: Dependency = { kind: 'settled' }
const failed: Dependency = { kind: 'failed', reason: 'boom' }

describe('readinessOf', () => {
  it.each([
    ['one pending before the deadline', [settled, pending], false, { kind: 'loading' }],
    ['a failure among pending and settled, before the deadline', [pending, failed, settled], false, { kind: 'error', reason: 'boom' }],
    ['a failure among pending and settled, after the deadline', [pending, failed, settled], true, { kind: 'error', reason: 'boom' }],
    ['pending past the deadline', [settled, pending], true, { kind: 'timeout', reason: READ_TIMED_OUT }],
    ['all settled', [settled, settled], false, { kind: 'ready' }],
    ['all settled after the deadline (late settle)', [settled, settled], true, { kind: 'ready' }],
    ['no dependencies', [], false, { kind: 'ready' }],
  ] as const)('%s', (_name, deps, timedOut, expected) => {
    expect(readinessOf(deps, timedOut)).toEqual(expected)
  })

  it('uses a 15 second deadline that the timeout copy names', () => {
    expect(READ_TIMEOUT_MS).toBe(15_000)
    expect(READ_TIMED_OUT).toBe('The read timed out after 15 seconds.')
  })
})

describe('queryDependency', () => {
  it.each([
    ['pending', { data: undefined, status: 'pending' }, pending],
    ['errored with a message', { data: undefined, status: 'error', error: { message: 'nope' } }, { kind: 'failed', reason: 'nope' }],
    ['errored without a message', { data: undefined, status: 'error', error: null }, { kind: 'failed', reason: READ_FAILED }],
    ['stale data plus a refetch error', { data: 1, status: 'error', error: { message: 'nope' } }, settled],
    ['success', { data: 1, status: 'success' }, settled],
  ] as const)('%s', (_name, query, expected) => {
    expect(queryDependency(query)).toEqual(expected)
  })
})

describe('queryDependency with a rejected option', () => {
  it('uses the supplied copy for a rejected invoke', () => {
    expect(queryDependency({ data: undefined, status: 'error', error: { message: 'nope' } }, (message) => `Could not read: ${message}`)).toEqual({ kind: 'failed', reason: 'Could not read: nope' })
  })
})

describe('okDependency', () => {
  type Envelope = { readonly ok: true } | { readonly ok: false; readonly message: string }
  const failure = (data: { readonly message: string }): string => data.message
  it.each([
    ['no data', { data: undefined, status: 'pending' }, pending],
    ['rejected', { data: undefined, status: 'error', error: { message: 'nope' } }, { kind: 'failed', reason: 'rejected: nope' }],
    ['ok false', { data: { ok: false, message: 'bad' }, status: 'success' }, { kind: 'failed', reason: 'bad' }],
    ['ok true', { data: { ok: true }, status: 'success' }, settled],
  ] as const)('%s', (_name, query, expected) => {
    const envelope: { data: Envelope | undefined; status: 'pending' | 'error' | 'success'; error?: { message: string } | null } = { ...query }
    expect(okDependency(envelope, failure, (message) => `rejected: ${message}`)).toEqual(expected)
  })
})

describe('optionalDependency', () => {
  it.each([
    ['pending', { data: undefined, status: 'pending' }, pending],
    ['errored', { data: undefined, status: 'error' }, settled],
    ['loaded', { data: 1, status: 'success' }, settled],
  ] as const)('%s', (_name, query, expected) => {
    expect(optionalDependency(query)).toEqual(expected)
  })
})

describe('snapshotDependency', () => {
  const snapshotWith = (read: SnapshotRead): BoardSnapshot => boardSnapshot([], undefined, { read })
  it.each([
    ['unread', { kind: 'unread' }, pending],
    ['read', { kind: 'read' }, settled],
    ['registry-failed', { kind: 'registry-failed', failure: 'registry-unreadable', message: 'unreadable' }, { kind: 'failed', reason: 'unreadable' }],
  ] as const)('%s', (_name, read, expected) => {
    expect(snapshotDependency({ data: snapshotWith(read), status: 'success' })).toEqual(expected)
  })

  it('stays pending while the query has no data', () => {
    expect(snapshotDependency({ data: undefined, status: 'pending' })).toEqual(pending)
  })
})

describe('reposListDependency', () => {
  it.each([
    ['ok', { ok: true, repositories: [] }, settled],
    ['not ok', { ok: false, kind: 'registry-unreadable', message: 'unreadable' }, { kind: 'failed', reason: 'unreadable' }],
  ] as const)('%s', (_name, data, expected) => {
    const response: ReposListResponse = data
    expect(reposListDependency({ data: response, status: 'success' })).toEqual(expected)
  })
})

describe('pageStateOf', () => {
  it.each([
    [{ kind: 'loading' }, false, 'loading'],
    [{ kind: 'error', reason: 'x' }, false, 'error'],
    [{ kind: 'timeout', reason: 'x' }, false, 'error'],
    [{ kind: 'ready' }, true, 'empty'],
    [{ kind: 'ready' }, false, 'ready'],
  ] as const)('%j with isEmpty %s is %s', (readiness, isEmpty, expected) => {
    expect(pageStateOf(readiness, isEmpty)).toBe(expected)
  })
})
