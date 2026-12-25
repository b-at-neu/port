import { describe, expect, it } from 'vitest'
import { isStuckTicket, stuckRepo } from '@/utils/pipeline/stuck'
import type { EscalationRecord, StuckRepoInput } from '@/utils/pipeline/stuck'
import type { TicketView } from '@/utils/pipeline/stages'
import type { Gate } from '@/utils/pipeline/ticket'
import type { DispatchOwner, RunState } from '@/types/dispatch'

// --- helpers ---

const waiting = (gate: Gate): TicketView => ({ stage: 'implement', status: { kind: 'waiting-on-you', gate } })
const queued = (): TicketView => ({ stage: 'implement', status: { kind: 'queued', reason: 'new' } })
const running = (): TicketView => ({ stage: 'implement', status: { kind: 'running' } })
const blocked = (): TicketView => ({ stage: 'implement', status: { kind: 'blocked' } })

const repo = (overrides: Partial<StuckRepoInput> = {}): StuckRepoInput => ({
  runState: 'dispatching',
  storeUnreadable: false,
  owner: 'app',
  queued: 1,
  ...overrides,
})

// --- isStuckTicket ---

describe('isStuckTicket', () => {
  const none: EscalationRecord = { detail: '', comments: [] }
  const commented: EscalationRecord = { detail: '', comments: [{ body: '## Pipeline Escalation\nchecks stayed red', createdAt: '2026-01-01T00:00:00Z' }] }
  const rows: readonly { readonly name: string; readonly view: TicketView; readonly record: EscalationRecord; readonly expected: boolean }[] = [
    // escalation gate: stuck only when the lack of a reason is proven
    { name: 'escalation, no reason', view: waiting('escalation'), record: none, expected: true },
    { name: 'escalation, reason in a comment', view: waiting('escalation'), record: commented, expected: false },
    { name: 'escalation, reason in status detail', view: waiting('escalation'), record: { detail: 'cycle-cap', comments: [] }, expected: false },
    { name: 'escalation, issue whose comments were never read', view: waiting('escalation'), record: { detail: '', comments: null }, expected: false },
    // other gates: never stuck
    { name: 'plan-approval, no reason', view: waiting('plan-approval'), record: none, expected: false },
    { name: 'merge, no reason', view: waiting('merge'), record: none, expected: false },
    { name: 'question, no reason', view: waiting('question'), record: none, expected: false },
    { name: 'permission, no reason', view: waiting('permission'), record: none, expected: false },
    { name: 'interrupted, no reason', view: waiting('interrupted'), record: none, expected: false },
    // non-waiting statuses: never stuck
    { name: 'queued, no reason', view: queued(), record: none, expected: false },
    { name: 'running, no reason', view: running(), record: none, expected: false },
    { name: 'blocked, no reason', view: blocked(), record: none, expected: false },
  ]

  for (const row of rows) {
    it(row.name, () => {
      expect(isStuckTicket(row.view, row.record)).toBe(row.expected)
    })
  }
})

// --- stuckRepo ---

describe('stuckRepo', () => {
  const owners: readonly DispatchOwner[] = ['app', 'none', 'terminal', 'unreadable']
  const runStates: readonly (RunState | null)[] = [null, 'paused', 'draining', 'dispatching']

  // Terminal owner exits early regardless of queued count or run state.
  it.each(runStates)('terminal owner, runState=%s, returns null', (runState) => {
    expect(stuckRepo(repo({ owner: 'terminal', runState, queued: 5 }))).toBeNull()
  })

  // No queued tickets exits early regardless of owner or run state.
  it.each(owners)('owner=%s, queued=0, returns null', (owner) => {
    expect(stuckRepo(repo({ owner, queued: 0 }))).toBeNull()
  })

  // storeUnreadable beats runState (once owner is not terminal and queued > 0).
  it.each(['app', 'none', 'unreadable'] as const)('owner=%s, storeUnreadable, returns unreadable', (owner) => {
    expect(stuckRepo(repo({ owner, storeUnreadable: true, runState: null, queued: 3 }))).toBe('unreadable')
    expect(stuckRepo(repo({ owner, storeUnreadable: true, runState: 'paused', queued: 3 }))).toBe('unreadable')
    expect(stuckRepo(repo({ owner, storeUnreadable: true, runState: 'dispatching', queued: 3 }))).toBe('unreadable')
  })

  // null runState → no-run-state (not terminal, queued > 0, not storeUnreadable).
  it.each(['app', 'none', 'unreadable'] as const)('owner=%s, runState=null, returns no-run-state', (owner) => {
    expect(stuckRepo(repo({ owner, storeUnreadable: false, runState: null, queued: 2 }))).toBe('no-run-state')
  })

  // paused runState → paused (not terminal, queued > 0, not storeUnreadable, entry exists).
  it.each(['app', 'none', 'unreadable'] as const)('owner=%s, runState=paused, returns paused', (owner) => {
    expect(stuckRepo(repo({ owner, storeUnreadable: false, runState: 'paused', queued: 2 }))).toBe('paused')
  })

  // Active run states → null (not stuck).
  it.each(['dispatching', 'draining'] as const)('runState=%s, not storeUnreadable, returns null', (runState) => {
    expect(stuckRepo(repo({ owner: 'app', storeUnreadable: false, runState, queued: 5 }))).toBeNull()
    expect(stuckRepo(repo({ owner: 'none', storeUnreadable: false, runState, queued: 5 }))).toBeNull()
  })

  // Cause precedence: unreadable > no-run-state > paused.
  it('storeUnreadable takes precedence over no-run-state', () => {
    expect(stuckRepo(repo({ storeUnreadable: true, runState: null, queued: 1 }))).toBe('unreadable')
  })

  it('no-run-state takes precedence over paused (null entry means no entry, not "paused")', () => {
    // null runState is a missing entry, so it returns 'no-run-state', not 'paused'.
    expect(stuckRepo(repo({ storeUnreadable: false, runState: null, queued: 1 }))).toBe('no-run-state')
  })

  it('storeUnreadable takes precedence over paused', () => {
    expect(stuckRepo(repo({ storeUnreadable: true, runState: 'paused', queued: 1 }))).toBe('unreadable')
  })
})
