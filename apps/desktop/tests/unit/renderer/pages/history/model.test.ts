import { describe, expect, it } from 'vitest'
import { historyDependencies } from '@/renderer/pages/history/model'
import { readinessOf } from '@/renderer/components/readiness'
import type { QueryLike } from '@/renderer/components/readiness'
import type { SessionMarks } from '@/types/hosting'
import type { ReposListResponse } from '@/types/ipc'
import type { SessionScan } from '@/types/sessions'

const OK_SCAN: SessionScan = { ok: true, sessions: [], agents: [], unattributed: 0, unresolved: [], unreadable: [], scannedProjects: 0, scanMs: 0, scannedAt: '2026-01-01T00:00:00Z' }
const FAILED_SCAN: SessionScan = { ok: false, kind: 'claude-home-missing', message: 'missing', scannedAt: '2026-01-01T00:00:00Z' }
const MARKS: SessionMarks = { pinned: [], archived: [] }
const REPOS: ReposListResponse = { ok: true, repositories: [] }

function query<D>(data: D | undefined, status: QueryLike<D>['status'] = data === undefined ? 'pending' : 'success'): QueryLike<D> {
  return { data, status }
}

describe('historyDependencies', () => {
  it.each<readonly [string, QueryLike<SessionScan>, QueryLike<SessionMarks>, QueryLike<ReposListResponse>, 'loading' | 'error' | 'ready']>([
    ['the scan pending', query<SessionScan>(undefined), query(MARKS), query(REPOS), 'loading'],
    ['the scan failed', query(FAILED_SCAN), query(MARKS), query(REPOS), 'error'],
    ['the scan rejected', query<SessionScan>(undefined, 'error'), query(MARKS), query(REPOS), 'error'],
    ['the scan ok with the marks pending', query(OK_SCAN), query<SessionMarks>(undefined), query(REPOS), 'loading'],
    ['the scan ok with the repositories pending', query(OK_SCAN), query(MARKS), query<ReposListResponse>(undefined), 'loading'],
    ['the scan ok with the marks errored', query(OK_SCAN), query<SessionMarks>(undefined, 'error'), query(REPOS), 'ready'],
    ['everything loaded', query(OK_SCAN), query(MARKS), query(REPOS), 'ready'],
  ])('%s', (_name, scan, marks, repos, kind) => {
    expect(readinessOf(historyDependencies(scan, marks, repos), false).kind).toBe(kind)
  })
})
