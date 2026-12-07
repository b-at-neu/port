import { describe, expect, it } from 'vitest'
import { connectionsDependencies } from '@/renderer/pages/settings/connections-model'
import { auditDependencies } from '@/renderer/pages/settings/audit/model'
import { incidentRecordsDependency, incidentsDependencies } from '@/renderer/pages/settings/incidents/model'
import { readinessOf } from '@/renderer/components/readiness'
import type { QueryLike, Readiness } from '@/renderer/components/readiness'
import type { BoardSnapshot, SnapshotRead } from '@/types/board'
import type { IncidentGroupsRead, IncidentListRead } from '@/types/incidents'
import type { ReposListResponse } from '@/types/ipc'
import type { AuditRead } from '@/types/writes'
import { boardSnapshot } from '../../../../support/board-snapshot'

type Kind = Readiness['kind']

const READ_AT = '2026-01-01T00:00:00Z'
const REPOS: ReposListResponse = { ok: true, repositories: [] }

function query<D>(data: D | undefined, status: QueryLike<D>['status'] = data === undefined ? 'pending' : 'success'): QueryLike<D> {
  return { data, status }
}

const snapshotWith = (read: SnapshotRead): BoardSnapshot => boardSnapshot([], undefined, { read })

describe('connectionsDependencies', () => {
  it.each<readonly [string, SnapshotRead, Kind]>([
    ['the snapshot unread', { kind: 'unread' }, 'loading'],
    ['the registry failed', { kind: 'registry-failed', failure: 'registry-unreadable', message: 'unreadable' }, 'error'],
    ['the snapshot read', { kind: 'read' }, 'ready'],
  ])('%s', (_name, read, kind) => {
    expect(readinessOf(connectionsDependencies(query(snapshotWith(read)), query(REPOS)), false).kind).toBe(kind)
  })
})

describe('auditDependencies', () => {
  const entries: AuditRead = { ok: true, entries: [], malformed: 0, previousPath: null, readAt: READ_AT }
  const failed: AuditRead = { ok: false, kind: 'io', message: 'nope', readAt: READ_AT }
  it.each<readonly [string, QueryLike<AuditRead>, QueryLike<ReposListResponse>, Kind]>([
    ['the read pending', query<AuditRead>(undefined), query(REPOS), 'loading'],
    ['the read failed', query(failed), query(REPOS), 'error'],
    ['the read ok with the repositories errored', query(entries), query<ReposListResponse>(undefined, 'error'), 'ready'],
  ])('%s', (_name, audit, repos, kind) => {
    expect(readinessOf(auditDependencies(audit, repos), false).kind).toBe(kind)
  })
})

describe('incidentsDependencies', () => {
  const groups: IncidentGroupsRead = { ok: true, groups: [], malformed: 0, pruned: null, readAt: READ_AT }
  const failed: IncidentGroupsRead = { ok: false, kind: 'io', message: 'nope', readAt: READ_AT }
  it.each<readonly [string, QueryLike<IncidentGroupsRead>, QueryLike<ReposListResponse>, Kind]>([
    ['the read pending', query<IncidentGroupsRead>(undefined), query(REPOS), 'loading'],
    ['the read failed', query(failed), query(REPOS), 'error'],
    ['the read ok with the repositories errored', query(groups), query<ReposListResponse>(undefined, 'error'), 'ready'],
  ])('%s', (_name, incidents, repos, kind) => {
    expect(readinessOf(incidentsDependencies(incidents, repos), false).kind).toBe(kind)
  })
})

describe('incidentRecordsDependency', () => {
  const records: IncidentListRead = { ok: true, records: [], readAt: READ_AT }
  const failed: IncidentListRead = { ok: false, kind: 'io', message: 'nope', readAt: READ_AT }
  it.each<readonly [string, QueryLike<IncidentListRead>, Kind]>([
    ['pending', query<IncidentListRead>(undefined), 'loading'],
    ['failed', query(failed), 'error'],
    ['loaded', query(records), 'ready'],
  ])('%s', (_name, list, kind) => {
    expect(readinessOf([incidentRecordsDependency(list)], false).kind).toBe(kind)
  })
})
