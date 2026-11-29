import { describe, expect, it } from 'vitest'
import { escalatedAtOf, integrationRedHeld } from '@/main/pipeline/tick/holds'
import type { TrackedReconciled } from '@/main/pipeline/tick/holds'
import type { Event } from '@/utils/pipeline/ticket'
import { reconciledItem } from '../../../../support/board-snapshot'
import { queuedAt, ticketAt } from '../../../../support/tickets'

const event = (at: string, to: Event['to']): Event => ({ at, action: 'move', actor: null, to, legacy: null })

describe('escalatedAtOf', () => {
  it.each([
    { name: 'a transition with no destination', history: [event('t1', null)], expected: [] },
    { name: 'waiting on you at review', history: [event('t1', { stage: 'review', status: 'waiting-on-you' })], expected: ['t1'] },
    { name: 'waiting on you at plan or merge, which are plain approvals', history: [event('t1', { stage: 'plan', status: 'waiting-on-you' }), event('t2', { stage: 'merge', status: 'waiting-on-you' })], expected: [] },
    { name: 'a queued destination', history: [event('t1', { stage: 'review', status: 'queued' })], expected: [] },
  ])('reads $name', ({ history, expected }) => {
    expect(escalatedAtOf(ticketAt('review', queuedAt(), { history }))).toEqual(expected)
  })
})

describe('integrationRedHeld', () => {
  it('proceeds on an item with no comments, no head and unreadable integration checks', () => {
    const item = reconciledItem({ kind: 'pull-request', number: 5, headRefOid: null, comments: undefined }) as TrackedReconciled
    expect(integrationRedHeld(item, null, new Date('2026-01-01T00:00:00Z'))).toBeNull()
  })
})
