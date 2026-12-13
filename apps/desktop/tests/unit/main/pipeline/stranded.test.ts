import { describe, expect, it } from 'vitest'
import { repairOf, type Repair, type RepairFacts } from '@/main/pipeline/stranded'
import type { StageOutcome } from '@/types/stage-session'
import type { StagePlanFile } from '@/utils/pipeline/ticket'

const ENDED = '2026-11-23T12:00:00.000Z'
const LATE = new Date('2026-11-23T12:02:00.000Z')
const SOON = new Date('2026-11-23T12:00:30.000Z')
const outcome = (token: string): StageOutcome => ({ kind: 'completed', detail: null, costUsd: null, resetsAt: null, worktree: 'removed', operatorJoined: false, handback: { token, arg: null } })
const PLAN: StagePlanFile = { kind: 'read', body: '## Plan' }
const facts = (overrides: Partial<RepairFacts> = {}): RepairFacts => ({ pending: false, result: null, now: LATE, ...overrides })

describe('repairOf', () => {
  it.each<[string, Parameters<typeof repairOf>[0], RepairFacts, Repair]>([
    ['waits while a settle is in flight', { outcome: outcome('pr-opened'), plan: null, endedAt: ENDED }, facts({ pending: true }), { kind: 'wait' }],
    ['waits inside the grace window', { outcome: outcome('pr-opened'), plan: null, endedAt: ENDED }, facts({ now: SOON }), { kind: 'wait' }],
    ['settles a hand-back that never landed', { outcome: outcome('pr-opened'), plan: null, endedAt: ENDED }, facts(), { kind: 'settle', plan: null }],
    ['settles a plan-written run from its stored plan', { outcome: outcome('plan-written'), plan: PLAN, endedAt: ENDED }, facts(), { kind: 'settle', plan: PLAN }],
    ['escalates a plan-written run with no stored plan', { outcome: outcome('plan-written'), plan: null, endedAt: ENDED }, facts(), { kind: 'escalate', reason: 'no-plan-file', detail: null }],
    ['escalates a write this process saw refused', { outcome: outcome('pr-opened'), plan: null, endedAt: ENDED }, facts({ result: { kind: 'refused', reason: 'moved', detail: null } }), { kind: 'escalate', reason: 'refused', detail: 'moved' }],
    ['escalates a write that applied yet left the ticket running', { outcome: outcome('pr-opened'), plan: null, endedAt: ENDED }, facts({ result: { kind: 'applied' } }), { kind: 'escalate', reason: 'settled-but-running', detail: null }],
  ])('%s', (_name, stranded, given, expected) => {
    expect(repairOf(stranded, given)).toEqual(expected)
  })
})
