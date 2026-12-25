import { describe, expect, it } from 'vitest'
import { isStuckTicket, stuckRepo } from '@/utils/pipeline/stuck'
import type { StuckRepoInput } from '@/utils/pipeline/stuck'
import type { TicketView } from '@/utils/pipeline/stages'
import type { Gate } from '@/utils/pipeline/ticket'
import type { DispatchOwner, RunState } from '@/types/dispatch'

// --- helpers ---

const waiting = (gate: Gate): TicketView => ({ stage: 'implement', status: { kind: 'waiting-on-you', gate, detail: '' } })
const queued = (): TicketView => ({ stage: 'implement', status: { kind: 'queued', reason: 'new', since: null } })
const running = (): TicketView => ({ stage: 'implement', status: { kind: 'running', runId: null } })
const blocked = (): TicketView => ({ stage: 'implement', status: { kind: 'blocked', on: [], reason: '' } })

const repo = (overrides: Partial<StuckRepoInput> = {}): StuckRepoInput => ({
  runState: 'dispatching',
  storeUnreadable: false,
  owner: 'app',
  queued: 1,
  ...overrides,
})

// --- isStuckTicket ---

describe('isStuckTicket', () => {
  const rows: readonly { readonly name: string; readonly view: TicketView; readonly hasReason: boolean; readonly expected: boolean }[] = [
    // escalation gate: stuck only when no reason
    { name: 'escalation, no reason', view: waiting('escalation'), hasReason: false, expected: true },
    { name: 'escalation, has reason', view: waiting('escalation'), hasReason: true, expected: false },
    // other gates: never stuck regardless of hasReason
    { name: 'plan-approval, no reason', view: waiting('plan-approval'), hasReason: false, expected: false },
    { name: 'plan-approval, has reason', view: waiting('plan-approval'), hasReason: true, expected: false },
    { name: 'merge, no reason', view: waiting('merge'), hasReason: false, expected: false },
    { name: 'merge, has reason', view: waiting('merge'), hasReason: true, expected: false },
    { name: 'question, no reason', view: waiting('question'), hasReason: false, expected: false },
    { name: 'question, has reason', view: waiting('question'), hasReason: true, expected: false },
    { name: 'permission, no reason', view: waiting('permission'), hasReason: false, expected: false },
    { name: 'permission, has reason', view: waiting('permission'), hasReason: true, expected: false },
    { name: 'interrupted, no reason', view: waiting('interrupted'), hasReason: false, expected: false },
    { name: 'interrupted, has reason', view: waiting('interrupted'), hasReason: true, expected: false },
    // non-waiting statuses: never stuck
    { name: 'queued, no reason', view: queued(), hasReason: false, expected: false },
    { name: 'running, no reason', view: running(), hasReason: false, expected: false },
    { name: 'blocked, no reason', view: blocked(), hasReason: false, expected: false },
  ]

  for (const row of rows) {
    it(row.name, () => {
      expect(isStuckTicket(row.view, row.hasReason)).toBe(row.expected)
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
