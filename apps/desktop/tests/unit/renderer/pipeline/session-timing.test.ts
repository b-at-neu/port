import { describe, expect, it } from 'vitest'
import type { TicketSessionLink } from '@/types/board'
import { sessionTiming, ticketTotals } from '@/renderer/pipeline/session-timing'

const NOW = new Date('2026-01-01T12:00:00.000Z')
const MIN = 60_000

function at(minutesAgo: number): string {
  return new Date(NOW.getTime() - minutesAgo * MIN).toISOString()
}

function link(overrides: Partial<TicketSessionLink>): TicketSessionLink {
  return {
    key: 'k',
    who: { kind: 'you' },
    phase: 'plan',
    state: 'ended',
    at: at(60),
    endedAt: at(30),
    lastActiveAt: null,
    costUsd: null,
    operatorJoined: false,
    title: null,
    open: { kind: 'transcript', sessionId: 's', agentId: null },
    ...overrides,
  }
}

describe('sessionTiming', () => {
  const cases: readonly { name: string; link: TicketSessionLink; expected: ReturnType<typeof sessionTiming> }[] = [
    { name: 'live counts to now', link: link({ state: 'live', at: at(12), endedAt: null }), expected: { durationMs: 12 * MIN, lastActiveAt: null, live: true } },
    { name: 'ended spans start to end', link: link({ at: at(60), endedAt: at(30) }), expected: { durationMs: 30 * MIN, lastActiveAt: null, live: false } },
    { name: 'started has no known end', link: link({ state: 'started', endedAt: null }), expected: { durationMs: null, lastActiveAt: null, live: false } },
    { name: 'seen passes last active through', link: link({ state: 'seen', endedAt: null, lastActiveAt: at(5) }), expected: { durationMs: null, lastActiveAt: at(5), live: false } },
    { name: 'unparseable start', link: link({ at: 'nope' }), expected: { durationMs: null, lastActiveAt: null, live: false } },
    { name: 'end before start', link: link({ at: at(30), endedAt: at(60) }), expected: { durationMs: null, lastActiveAt: null, live: false } },
    { name: 'ended without an end time', link: link({ endedAt: null }), expected: { durationMs: null, lastActiveAt: null, live: false } },
  ]
  it.each(cases)('$name', ({ link: input, expected }) => {
    expect(sessionTiming(input, NOW)).toEqual(expected)
  })
})

describe('ticketTotals', () => {
  const cases: readonly { name: string; links: readonly TicketSessionLink[]; expected: ReturnType<typeof ticketTotals> }[] = [
    { name: 'empty', links: [], expected: { runTimeMs: null, costUsd: null, sessions: 0 } },
    {
      name: 'disjoint sessions sum',
      links: [link({ at: at(100), endedAt: at(80), costUsd: 0.5 }), link({ at: at(60), endedAt: at(30), costUsd: 0.25 })],
      expected: { runTimeMs: 50 * MIN, costUsd: 0.75, sessions: 2 },
    },
    {
      name: 'overlap counts once',
      links: [link({ at: at(100), endedAt: at(60) }), link({ at: at(80), endedAt: at(40) })],
      expected: { runTimeMs: 60 * MIN, costUsd: null, sessions: 2 },
    },
    {
      name: 'contained session adds nothing',
      links: [link({ at: at(100), endedAt: at(40) }), link({ at: at(80), endedAt: at(60) })],
      expected: { runTimeMs: 60 * MIN, costUsd: null, sessions: 2 },
    },
    {
      name: 'live counts to now',
      links: [link({ at: at(100), endedAt: at(90) }), link({ state: 'live', at: at(20), endedAt: null })],
      expected: { runTimeMs: 30 * MIN, costUsd: null, sessions: 2 },
    },
    {
      name: 'unknown durations and costs are skipped',
      links: [link({ state: 'started', endedAt: null, costUsd: null }), link({ at: at(20), endedAt: at(10), costUsd: 1 })],
      expected: { runTimeMs: 10 * MIN, costUsd: 1, sessions: 2 },
    },
    {
      name: 'all unknown',
      links: [link({ state: 'seen', endedAt: null }), link({ state: 'started', endedAt: null })],
      expected: { runTimeMs: null, costUsd: null, sessions: 2 },
    },
  ]
  it.each(cases)('$name', ({ links, expected }) => {
    expect(ticketTotals(links, NOW)).toEqual(expected)
  })
})
