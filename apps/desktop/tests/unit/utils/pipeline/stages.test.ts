import { describe, expect, it } from 'vitest'
import type { PhaseSegmentState } from '@/types/board'
import type { StageAgent } from '@/types/tick'
import {
  STAGE_TABLE,
  agentPhase,
  agentStage,
  agentStageName,
  columnOf,
  liveStageName,
  liveStageOf,
  needsYouKindOf,
  phaseOf,
  phaseSegmentsOf,
  stageGroupOf,
  stageNameOf,
  stageRowOf,
  waitsOnYou,
} from '@/utils/pipeline/stages'
import type { StageStatus, TicketView } from '@/utils/pipeline/stages'
import { STAGES, STATUS_KINDS, gateSchema, queueReasonSchema } from '@/utils/pipeline/ticket'
import type { Stage } from '@/utils/pipeline/ticket'

const view = (stage: Stage, status: StageStatus): TicketView => ({ stage, status })
const queued = (stage: Stage, reason: 'new' | 'changes-requested' | 'retry' = 'new') => view(stage, { kind: 'queued', reason })
const running = (stage: Stage) => view(stage, { kind: 'running' })
const waiting = (stage: Stage, gate: (typeof gateSchema.options)[number]) => view(stage, { kind: 'waiting-on-you', gate })
const blocked = (stage: Stage) => view(stage, { kind: 'blocked' })
const MERGED = view('merge', { kind: 'done' })

describe('stageRowOf', () => {
  it.each([
    [queued('plan'), 'Queued', 'plan', null, 'plan'],
    [queued('plan', 'changes-requested'), 'Replanning', 'plan', null, 'plan'],
    [running('plan'), 'Planning', 'plan', null, 'plan'],
    [waiting('plan', 'plan-approval'), 'Plan review', 'plan', 'plan-review', 'plan'],
    [queued('implement'), 'Plan approved', 'implement', null, 'implement'],
    [running('implement'), 'Implementing', 'implement', null, 'implement'],
    [queued('review'), 'Waiting for review', 'review', null, 'review'],
    [queued('revise', 'changes-requested'), 'Ready to revise', 'revision', null, 'revise'],
    [running('revise'), 'Revising', 'revision', null, 'revise'],
    [queued('refresh'), 'Ready to refresh', 'revision', null, 'refresh'],
    [running('refresh'), 'Refreshing', 'revision', null, 'refresh'],
    [waiting('merge', 'merge'), 'Ready to merge', 'merge', 'ready-to-merge', 'done'],
    [waiting('implement', 'escalation'), 'Needs you', 'implement', 'needs-human', 'needs-you'],
    [waiting('review', 'escalation'), 'Needs you', 'review', 'needs-human', 'needs-you'],
    [waiting('review', 'question'), 'Needs you', 'review', null, 'needs-you'],
    [blocked('implement'), 'Blocked', 'implement', 'blocked', 'needs-you'],
    [blocked('review'), 'Blocked', 'review', 'blocked', 'needs-you'],
    [MERGED, 'Merged', 'merge', null, 'done'],
  ] as const)('%#: %s', (v, name, phase, needsYou, palette) => {
    expect(stageRowOf(v)).toMatchObject({ name, phase, needsYou, palette })
  })

  it('an absent view is unstaged: no phase, no palette', () => {
    expect(stageRowOf(null)).toMatchObject({ name: 'Unstaged', phase: null, needsYou: null, palette: null })
  })

  it('the held cell reads "Held" and carries no agent, keeping the stage palette and phase', () => {
    for (const stage of STAGES) {
      expect(STAGE_TABLE[stage].held.name).toBe('Held')
      expect(STAGE_TABLE[stage].held.agent).toBeNull()
      expect(STAGE_TABLE[stage].held.palette).toBe(STAGE_TABLE[stage].queued.palette)
      expect(STAGE_TABLE[stage].held.phase).toBe(STAGE_TABLE[stage].queued.phase)
    }
  })

  it('every cell of every stage is defined', () => {
    for (const stage of STAGES) for (const kind of STATUS_KINDS) expect(STAGE_TABLE[stage][kind].name).not.toBe('')
  })

  it('only escalation and blocked cells draw attention, and every gate escalates in the needs-you palette', () => {
    for (const gate of gateSchema.options) {
      const row = stageRowOf(waiting('plan', gate))
      expect(row.attention).toBe(gate !== 'plan-approval' && gate !== 'merge')
    }
    expect(stageRowOf(running('implement')).attention).toBe(false)
    expect(stageRowOf(blocked('plan')).attention).toBe(true)
  })
})

describe('columnOf', () => {
  const EXPECTED: Readonly<Record<Stage, string>> = { plan: 'plan', implement: 'implement', review: 'review', revise: 'revise', refresh: 'revise', merge: 'merge' }

  it('puts every stage, in every status, queue reason and gate, in its stage column', () => {
    for (const stage of STAGES) {
      const views: TicketView[] = [running(stage), blocked(stage), view(stage, { kind: 'held' }), view(stage, { kind: 'done' })]
      for (const reason of queueReasonSchema.options) views.push(queued(stage, reason))
      for (const gate of gateSchema.options) views.push(waiting(stage, gate))
      for (const v of views) expect(columnOf(v)).toBe(EXPECTED[stage])
    }
  })

  it('a merged ticket is in merge', () => {
    expect(columnOf(MERGED)).toBe('merge')
  })
})

describe('waitsOnYou and needsYouKindOf', () => {
  it('waits only on a gate, and an auto-approval clears it', () => {
    expect(waitsOnYou(waiting('plan', 'plan-approval'), false)).toBe(true)
    expect(waitsOnYou(waiting('plan', 'plan-approval'), true)).toBe(false)
    expect(waitsOnYou(blocked('implement'), false)).toBe(false)
    expect(waitsOnYou(null, false)).toBe(false)
  })

  it('a blocked ticket still lists in Needs you, but auto-approving clears the kind', () => {
    expect(needsYouKindOf(blocked('implement'), false)).toBe('blocked')
    expect(needsYouKindOf(waiting('plan', 'plan-approval'), false)).toBe('plan-review')
    expect(needsYouKindOf(waiting('plan', 'plan-approval'), true)).toBeNull()
    expect(needsYouKindOf(running('plan'), false)).toBeNull()
  })

  it('every view agrees: every view of a stage shares one column and every staged view has a phase', () => {
    const views: TicketView[] = []
    for (const stage of STAGES) {
      for (const reason of queueReasonSchema.options) views.push(queued(stage, reason))
      for (const gate of gateSchema.options) views.push(waiting(stage, gate))
      views.push(running(stage), blocked(stage), view(stage, { kind: 'held' }), view(stage, { kind: 'done' }))
    }
    for (const v of views) {
      expect(phaseOf(v)).not.toBeNull()
      expect(columnOf(v)).toBe(columnOf(view(v.stage, { kind: 'running' })))
      expect(stageNameOf(v)).toBe(stageRowOf(v).name)
    }
  })
})

describe('phaseSegmentsOf', () => {
  const states = (v: TicketView | null): PhaseSegmentState[] => phaseSegmentsOf(v).map((s) => s.state)

  it('unstaged is all pending', () => {
    expect(states(null)).toEqual(['pending', 'pending', 'pending', 'pending', 'pending'])
  })

  it('plan running is the first segment, in the plan palette', () => {
    expect(states(running('plan'))).toEqual(['current-working', 'pending', 'pending', 'pending', 'pending'])
    expect(phaseSegmentsOf(running('plan'))[0]?.palette).toBe('plan')
  })

  it('an escalation is current-attention in the needs-you palette, earlier phases finished', () => {
    const segments = phaseSegmentsOf(waiting('review', 'escalation'))
    expect(segments.map((s) => s.state)).toEqual(['finished', 'finished', 'current-attention', 'pending', 'pending'])
    expect(segments[2]?.palette).toBe('needs-you')
    expect(segments[1]?.palette).toBe('implement')
  })

  it('refresh makes the revision segment current in the refresh palette', () => {
    const segments = phaseSegmentsOf(running('refresh'))
    expect(segments.map((s) => s.state)).toEqual(['finished', 'finished', 'finished', 'current-working', 'pending'])
    expect(segments[3]?.palette).toBe('refresh')
  })

  it('done is every phase complete', () => {
    expect(states(MERGED)).toEqual(['complete', 'complete', 'complete', 'complete', 'complete'])
  })
})

describe('stageGroupOf', () => {
  it('ranks by stage, then status kind, then reason or gate, with unstaged last', () => {
    const ordered = [queued('plan'), queued('plan', 'changes-requested'), running('plan'), waiting('plan', 'plan-approval'), blocked('plan'), queued('implement'), queued('refresh'), queued('merge')]
    const ranks = ordered.map((v) => stageGroupOf(v).rank)
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
    expect(new Set(ranks).size).toBe(ranks.length)
    expect(stageGroupOf(null)).toMatchObject({ key: 'unstaged' })
    expect(stageGroupOf(null).rank).toBeGreaterThan(Math.max(...ranks))
  })

  it('keys carry the reason or gate only where there is one', () => {
    expect(stageGroupOf(queued('plan', 'changes-requested')).key).toBe('plan:queued:changes-requested')
    expect(stageGroupOf(waiting('merge', 'merge')).key).toBe('merge:waiting-on-you:merge')
    expect(stageGroupOf(running('review')).key).toBe('review:running')
  })
})

describe('agent lookups', () => {
  it.each([
    ['plan', 'plan', 'Planning', 'plan'],
    ['impl', 'implement', 'Implementing', 'implement'],
    ['review', 'review', 'Reviewing', 'review'],
    ['revise', 'revise', 'Revising', 'revision'],
  ] as const)('%s agent', (agent: StageAgent, stage, name, phase) => {
    expect(agentStage(agent)).toBe(stage)
    expect(agentStageName(agent)).toBe(name)
    expect(agentPhase(agent)).toBe(phase)
  })
})

describe('liveStageOf', () => {
  it.each([
    ['revise', 'refresh', 'refresh'],
    ['revise', 'revise', 'revise'],
    ['revise', 'review', 'revise'],
    ['revise', null, 'revise'],
    ['plan', 'plan', 'plan'],
  ] as const)('%s agent on a %s ticket is %s', (agent: StageAgent, ticketStage: Stage | null, expected: Stage) => {
    expect(liveStageOf(agent, ticketStage)).toBe(expected)
    expect(liveStageName(agent, ticketStage)).toBe(STAGE_TABLE[expected].running.name)
  })
})
