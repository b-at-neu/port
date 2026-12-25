import { describe, expect, it } from 'vitest'
import { repoPillDependencies, runStateMenu } from '@/renderer/app/repo-pill'
import type { BoardSnapshot } from '@/types/board'
import type { RepoPill, RunStateDisplay } from '@/types/shell'
import { boardSnapshot } from '../../../support/board-snapshot'

type Store = BoardSnapshot['runStates']['store']

function query(data: BoardSnapshot | undefined, status: 'pending' | 'error' | 'success' = 'success') {
  return { data, status, error: null }
}

function withStore(store: Store): BoardSnapshot {
  return boardSnapshot([], undefined, { runStates: { store, repositories: [], unrecorded: [] } })
}

describe('repoPillDependencies', () => {
  it.each([
    { name: 'query pending', query: query(undefined, 'pending'), kinds: ['pending', 'pending'] },
    { name: 'read unread', query: query(boardSnapshot([], undefined, { read: { kind: 'unread' } })), kinds: ['pending', 'settled'] },
    { name: 'store unread', query: query(withStore({ kind: 'unread' })), kinds: ['settled', 'pending'] },
    { name: 'store unreadable', query: query(withStore({ kind: 'unreadable', message: 'bad', path: '/p' })), kinds: ['settled', 'settled'] },
    { name: 'registry failed', query: query(boardSnapshot([], undefined, { read: { kind: 'registry-failed', failure: 'registry-malformed', message: 'nope' } })), kinds: ['failed', 'settled'] },
    { name: 'all read', query: query(boardSnapshot()), kinds: ['settled', 'settled'] },
  ])('$name', ({ query: q, kinds }) => {
    expect(repoPillDependencies(q).map((dep) => dep.kind)).toEqual(kinds)
  })
})

const loading: RepoPill = { kind: 'loading', status: 'idle', label: 'l' }
const error: RepoPill = { kind: 'error', timedOut: false, status: 'danger', label: 'e', reason: 'why' }
const runState = (display: RunStateDisplay): RepoPill => ({ kind: 'run-state', display, status: 'idle', label: display })

function shape(pill: RepoPill, ownershipReason: string | null) {
  return runStateMenu(pill, ownershipReason).map((entry) => ({ key: entry.key, current: entry.current, disabled: entry.disabledReason !== null }))
}

describe('runStateMenu', () => {
  it.each([
    { name: 'loading', pill: loading, owner: null, expected: [['run', false, true], ['drain', false, true], ['stop', false, true]] },
    { name: 'error', pill: error, owner: null, expected: [['run', false, true], ['drain', false, true], ['stop', false, true], ['retry', false, false]] },
    { name: 'dispatching', pill: runState('dispatching'), owner: null, expected: [['run', true, true], ['drain', false, false], ['stop', false, false]] },
    { name: 'draining', pill: runState('draining'), owner: null, expected: [['run', false, false], ['drain', true, true], ['stop', false, false]] },
    { name: 'stopped', pill: runState('stopped'), owner: null, expected: [['run', false, false], ['drain', false, true], ['stop', true, true]] },
    { name: 'ownership reason while draining', pill: runState('draining'), owner: 'unreadable', expected: [['run', false, true], ['drain', true, true], ['stop', false, false]] },
    { name: 'ownership reason while dispatching', pill: runState('dispatching'), owner: 'unreadable', expected: [['run', true, true], ['drain', false, true], ['stop', false, false]] },
  ])('$name', ({ pill, owner, expected }) => {
    expect(shape(pill, owner)).toEqual(expected.map(([key, current, disabled]) => ({ key, current, disabled })))
  })
})
