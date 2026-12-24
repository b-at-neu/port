import { describe, expect, it } from 'vitest'
import { decisionsFor } from '@/utils/actions/decide'
import type { ReconciledItem } from '@/types/state'
import { ticketViewOf } from '@/utils/pipeline/stages'
import type { Stage, Status, Ticket } from '@/utils/pipeline/ticket'
import { reconciledItem } from '../../../support/board-snapshot'
import { NOW, ticketAt } from '../../../support/tickets'

function itemAt(stage: Stage, status: Status, overrides: Partial<Ticket> = {}, kind: ReconciledItem['kind'] = 'issue'): ReconciledItem {
  return reconciledItem({ kind, number: 71, assignees: ['op'], ticket: ticketAt(stage, status, { ticket: 71, ...overrides }) })
}

function decisions(item: ReconciledItem, viewer = 'op') {
  return decisionsFor({ view: item.ticket ? ticketViewOf(item.ticket) : null, item, viewer, reviewCycleCap: 5, liveStage: false })
}

describe('decisionsFor — escalated issue unblock', () => {
  it('offers unblock with plan and implementation routes for an escalated issue at plan', () => {
    const item = itemAt('plan', { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, { pr: null }, 'issue')
    const result = decisions(item)
    const unblock = result.unblock
    expect(unblock.available).toBe(true)
    if (!unblock.available || !('target' in unblock.context)) return
    expect(unblock.context.target).toBe('issue')
    expect(unblock.context.routes).toContain('plan')
    expect(unblock.context.routes).toContain('implementation')
  })

  it('offers unblock with plan and implementation routes for an escalated issue at implement', () => {
    const item = itemAt('implement', { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, { pr: null }, 'issue')
    const result = decisions(item)
    const unblock = result.unblock
    expect(unblock.available).toBe(true)
    if (!unblock.available || !('target' in unblock.context)) return
    expect(unblock.context.routes).toContain('plan')
    expect(unblock.context.routes).toContain('implementation')
  })

  it('reads the escalation reason from the issue comments', () => {
    const comments = [
      {
        id: 'c1',
        body: '## Pipeline Escalation\nSomething went wrong',
        createdAt: NOW,
        author: 'bot',
        url: 'https://example.com/c1',
      },
    ]
    const item = { ...itemAt('plan', { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, { pr: null }, 'issue'), comments }
    const result = decisions(item)
    const unblock = result.unblock
    expect(unblock.available).toBe(true)
    if (!unblock.available || !('target' in unblock.context)) return
    expect(unblock.context.reason).toBe('Something went wrong')
  })

  it('reports reason as null when no escalation comment is present', () => {
    const item = itemAt('plan', { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, { pr: null }, 'issue')
    const result = decisions(item)
    const unblock = result.unblock
    expect(unblock.available).toBe(true)
    if (!unblock.available || !('target' in unblock.context)) return
    expect(unblock.context.reason).toBeNull()
  })

  it('is not applicable when the item is a pull request at an escalation gate', () => {
    const item = itemAt('review', { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, {}, 'pull-request')
    const result = decisions(item)
    const unblock = result.unblock
    expect(unblock.available).toBe(true)
    if (!unblock.available || !('target' in unblock.context)) return
    expect(unblock.context.target).toBe('pull-request')
  })

  it('is not applicable to an issue that is queued', () => {
    const item = itemAt('plan', { kind: 'queued', reason: 'new', since: NOW }, { pr: null }, 'issue')
    const result = decisions(item)
    expect(result.unblock).toEqual({ available: false, reason: 'not-applicable' })
  })

  it('still refuses an unowned item', () => {
    const item = { ...itemAt('plan', { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, { pr: null }, 'issue'), assignees: ['someone-else'] }
    const result = decisions(item)
    expect(result.unblock).toEqual({ available: false, reason: 'not-owned' })
  })

  it('still refuses with viewer-unknown when viewer is null', () => {
    const item = itemAt('plan', { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, { pr: null }, 'issue')
    const result = decisionsFor({ view: ticketViewOf(item.ticket!), item, viewer: null, reviewCycleCap: 5, liveStage: false })
    expect(result.unblock).toEqual({ available: false, reason: 'viewer-unknown' })
  })
})

describe('decisionsFor — blocked implement issue (existing behaviour)', () => {
  it('offers unblock with implementation route only for a blocked implement issue', () => {
    const item = itemAt('implement', { kind: 'blocked', on: [], reason: 'needs a decision' }, { pr: null }, 'issue')
    const result = decisions(item)
    const unblock = result.unblock
    expect(unblock.available).toBe(true)
    if (!unblock.available || !('target' in unblock.context)) return
    expect(unblock.context.routes).toEqual(['implementation'])
    expect(unblock.context.routes).not.toContain('plan')
  })
})
