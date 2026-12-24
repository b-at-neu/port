import { describe, expect, it } from 'vitest'
import type { ReconciledItem } from '@/types/state'
import { actionsFor, overrideFor } from '@/utils/actions/plan'
import { ticketViewOfItem } from '@/utils/pipeline/stages'
import type { Stage, Status, Ticket } from '@/utils/pipeline/ticket'
import { reconciledItem } from '../../../support/board-snapshot'
import { NOW, queuedAt, ticketAt } from '../../../support/tickets'

const RUNNING: Status = { kind: 'running', runId: null }
const PAUSED: Status = { kind: 'held', on: 'paused', detail: 'retry' }
const MERGE_GATE: Status = { kind: 'waiting-on-you', gate: 'merge', detail: '' }
const PR: Ticket['pr'] = { number: 9, approvedAt: NOW }

function itemAt(stage: Stage, status: Status, overrides: Partial<Ticket> = {}, assignees: readonly string[] = ['op']): ReconciledItem {
  return reconciledItem({ number: 1, url: 'https://example.com', assignees: [...assignees], ticket: ticketAt(stage, status, { ticket: 1, ...overrides }) })
}

function actions(item: ReconciledItem, viewer: string | null = 'op') {
  return actionsFor({ view: ticketViewOfItem(item), item, viewer, approvalGate: true })
}

describe('actionsFor hold and resume', () => {
  it.each([
    ['queued', 'implement', queuedAt('new'), true, false],
    ['running', 'implement', RUNNING, true, false],
    ['paused', 'implement', PAUSED, false, true],
    ['waiting on the plan approval', 'plan', { kind: 'waiting-on-you', gate: 'plan-approval', detail: '' }, false, false],
  ] as const)('a %s ticket: hold %s, resume %s', (_name, stage, status, hold, resume) => {
    const result = actions(itemAt(stage, status))
    expect(result.hold.available).toBe(hold)
    expect(result.resume.available).toBe(resume)
  })

  it('refuses every ownership-gated action to a viewer who does not own the ticket', () => {
    const result = actions(itemAt('implement', RUNNING, {}, ['someone-else']))
    expect(result.hold).toEqual({ available: false, reason: 'not-owned' })
    expect(result.resume).toEqual({ available: false, reason: 'not-owned' })
  })
})

describe('overrideFor', () => {
  const targets = (item: ReconciledItem, viewer: string | null = 'op') => {
    const result = overrideFor({ view: ticketViewOfItem(item), item, viewer })
    return result.available ? result.targets : result.reason
  }

  it('offers plan and implement to a running implement without a pull request', () => {
    expect(targets(itemAt('implement', RUNNING, { pr: null }))).toEqual(['plan', 'implement'])
  })

  it('offers every stage but its own queued one to a running revise with a pull request', () => {
    expect(targets(itemAt('revise', RUNNING, { pr: PR }))).toEqual(['plan', 'review', 'revise', 'merge'])
  })

  it('includes merge for a ticket already at the merge gate so the operator can approve it', () => {
    expect(targets(itemAt('merge', MERGE_GATE, { pr: PR }))).toEqual(['plan', 'review', 'revise', 'merge'])
  })

  it('leaves out the stage a ticket is already queued at', () => {
    expect(targets(itemAt('plan', queuedAt('new'), { pr: null }))).toEqual(['implement'])
  })

  it('reports whether the head already carries an approving review', () => {
    const base = itemAt('revise', RUNNING, { pr: PR })
    const reviewed = (oid: string) => ({ ...base, headRefOid: 'sha1', reviews: [{ body: '## Code Review — Cycle 1 · approved\n0 open', submittedAt: NOW, commitOid: oid }] })
    const approved = (item: ReconciledItem) => {
      const result = overrideFor({ view: ticketViewOfItem(item), item, viewer: 'op' })
      return result.available && result.approvedHead
    }
    expect(approved(reviewed('sha1'))).toBe(true)
    expect(approved(reviewed('older'))).toBe(false)
  })

  it('refuses a viewer who is unknown or does not own the ticket', () => {
    expect(targets(itemAt('implement', RUNNING), null)).toBe('viewer-unknown')
    expect(targets(itemAt('implement', RUNNING, {}, ['someone-else']))).toBe('not-owned')
  })

  it('is not applicable to an untracked item or a finished ticket', () => {
    const untracked = reconciledItem({ number: 2, url: 'https://example.com', assignees: ['op'], ticket: null })
    expect(overrideFor({ view: null, item: untracked, viewer: 'op' })).toEqual({ available: false, reason: 'not-applicable' })
    expect(targets(itemAt('merge', { kind: 'done', at: NOW }, { pr: PR }))).toBe('not-applicable')
  })
})
