import { describe, expect, it } from 'vitest'
import { exitsOf } from '@/utils/pipeline/exits'
import { STAGES, STATUS_KINDS } from '@/utils/pipeline/ticket'
import type { Gate, QueueReason, Status, Ticket } from '@/utils/pipeline/ticket'
import { NOW } from '../../../support/tickets'

const PR: Ticket['pr'] = { number: 9, approvedAt: null }

function statusFor(kind: Status['kind'], gate?: Gate, reason?: QueueReason): Status {
  if (kind === 'queued') return { kind: 'queued', reason: reason ?? 'new', since: NOW }
  if (kind === 'held') return { kind: 'held', on: 'paused', detail: 'retry' }
  if (kind === 'running') return { kind: 'running', runId: null }
  if (kind === 'waiting-on-you') return { kind: 'waiting-on-you', gate: gate ?? 'escalation', detail: '' }
  if (kind === 'blocked') return { kind: 'blocked', on: [], reason: '' }
  return { kind: 'done', at: NOW }
}

describe('exitsOf — no dead ends for non-done states', () => {
  const GATES: readonly Gate[] = ['plan-approval', 'merge', 'question', 'permission', 'escalation', 'interrupted']
  const QUEUE_REASONS: readonly QueueReason[] = ['new', 'changes-requested', 'retry']
  const PR_OPTIONS: readonly [string, Ticket['pr']][] = [
    ['without pr', null],
    ['with pr', PR],
  ]

  for (const stage of STAGES) {
    for (const kind of STATUS_KINDS) {
      if (kind === 'done') continue

      if (kind === 'waiting-on-you') {
        for (const gate of GATES) {
          for (const [prLabel, pr] of PR_OPTIONS) {
            it(`${stage} ${kind}/${gate} ${prLabel} has at least one exit`, () => {
              const ticket = { stage, status: statusFor(kind, gate), pr }
              expect(exitsOf(ticket).length).toBeGreaterThan(0)
            })
          }
        }
      } else if (kind === 'queued') {
        for (const reason of QUEUE_REASONS) {
          for (const [prLabel, pr] of PR_OPTIONS) {
            it(`${stage} queued/${reason} ${prLabel} has at least one exit`, () => {
              const ticket = { stage, status: { kind: 'queued' as const, reason, since: NOW }, pr }
              expect(exitsOf(ticket).length).toBeGreaterThan(0)
            })
          }
        }
      } else {
        for (const [prLabel, pr] of PR_OPTIONS) {
          it(`${stage} ${kind} ${prLabel} has at least one exit`, () => {
            const ticket = { stage, status: statusFor(kind), pr }
            expect(exitsOf(ticket).length).toBeGreaterThan(0)
          })
        }
      }
    }
  }
})

describe('exitsOf — spot-checks', () => {
  it('an escalated issue (no PR) lists unblock plan and implementation', () => {
    const exits = exitsOf({ stage: 'plan', status: { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, pr: null })
    const unblockKinds = exits.filter((e) => e.kind === 'unblock').map((e) => e.route)
    expect(unblockKinds).toContain('plan')
    expect(unblockKinds).toContain('implementation')
    expect(unblockKinds).not.toContain('review')
    expect(unblockKinds).not.toContain('revision')
    expect(unblockKinds).not.toContain('refresh')
  })

  it('an escalated issue at implement (no PR) lists plan and implementation', () => {
    const exits = exitsOf({ stage: 'implement', status: { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, pr: null })
    const unblockKinds = exits.filter((e) => e.kind === 'unblock').map((e) => e.route)
    expect(unblockKinds).toContain('plan')
    expect(unblockKinds).toContain('implementation')
  })

  it('a blocked implement issue lists unblock implementation only', () => {
    const exits = exitsOf({ stage: 'implement', status: { kind: 'blocked', on: [], reason: '' }, pr: null })
    const unblockKinds = exits.filter((e) => e.kind === 'unblock').map((e) => e.route)
    expect(unblockKinds).toEqual(['implementation'])
  })

  it('an escalated PR lists refresh, review, revision', () => {
    const exits = exitsOf({ stage: 'review', status: { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, pr: PR })
    const unblockKinds = exits.filter((e) => e.kind === 'unblock').map((e) => e.route)
    expect(unblockKinds).toContain('refresh')
    expect(unblockKinds).toContain('review')
    expect(unblockKinds).toContain('revision')
    expect(unblockKinds).not.toContain('plan')
    expect(unblockKinds).not.toContain('implementation')
  })

  it('a done ticket has no exits', () => {
    expect(exitsOf({ stage: 'merge', status: { kind: 'done', at: NOW }, pr: PR })).toHaveLength(0)
  })

  it('a paused ticket lists resume only (not hold)', () => {
    const exits = exitsOf({ stage: 'plan', status: { kind: 'held', on: 'paused', detail: 'retry' }, pr: null })
    const kinds = exits.map((e) => e.kind)
    expect(kinds).toContain('resume')
    expect(kinds).not.toContain('hold')
  })

  it('a running ticket lists hold and retry', () => {
    const exits = exitsOf({ stage: 'implement', status: { kind: 'running', runId: null }, pr: null })
    const kinds = exits.map((e) => e.kind)
    expect(kinds).toContain('hold')
    expect(kinds).toContain('retry')
  })

  it('a queued review with PR lists refresh', () => {
    const exits = exitsOf({ stage: 'review', status: { kind: 'queued', reason: 'new', since: NOW }, pr: PR })
    expect(exits.some((e) => e.kind === 'refresh')).toBe(true)
  })

  it('a queued review without PR does not list refresh', () => {
    const exits = exitsOf({ stage: 'review', status: { kind: 'queued', reason: 'new', since: NOW }, pr: null })
    expect(exits.some((e) => e.kind === 'refresh')).toBe(false)
  })

  it('the plan-approval gate lists approve-plan and request-plan-changes', () => {
    const exits = exitsOf({ stage: 'plan', status: { kind: 'waiting-on-you', gate: 'plan-approval', detail: '' }, pr: null })
    const kinds = exits.map((e) => e.kind)
    expect(kinds).toContain('approve-plan')
    expect(kinds).toContain('request-plan-changes')
  })

  it('a revise/changes-requested ticket lists grant', () => {
    const exits = exitsOf({ stage: 'revise', status: { kind: 'queued', reason: 'changes-requested', since: NOW }, pr: PR })
    expect(exits.some((e) => e.kind === 'grant')).toBe(true)
  })

  it('the merge gate lists revise and refresh (with PR)', () => {
    const exits = exitsOf({ stage: 'merge', status: { kind: 'waiting-on-you', gate: 'merge', detail: '' }, pr: PR })
    const kinds = exits.map((e) => e.kind)
    expect(kinds).toContain('revise')
    expect(kinds).toContain('refresh')
  })
})
