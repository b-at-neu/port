import { describe, expect, it } from 'vitest'
import { snapshotDue, snapshotProps } from '@/utils/telemetry/snapshot'

const NOW = new Date('2026-03-10T12:00:00.000Z')
const HOUR = 60 * 60 * 1000

describe('snapshotDue', () => {
  it.each([
    [null, true],
    [new Date(NOW.getTime() - 23 * HOUR).toISOString(), false],
    [new Date(NOW.getTime() - 24 * HOUR).toISOString(), true],
    [new Date(NOW.getTime() + HOUR).toISOString(), true],
  ])('lastSentAt %s is due: %s', (lastSentAt, due) => {
    expect(snapshotDue(lastSentAt, NOW)).toBe(due)
  })
})

describe('snapshotProps', () => {
  const ticket = (stage: 'plan' | 'implement', kind: 'running' | 'done') => ({ stage, status: { kind } }) as never

  it('buckets every count and reports every key', () => {
    const props = snapshotProps({
      repositories: 3,
      tickets: [ticket('plan', 'running'), ticket('plan', 'running'), ticket('implement', 'done')],
      sessionStarts: [new Date(NOW.getTime() - HOUR).toISOString(), new Date(NOW.getTime() - 30 * HOUR).toISOString()],
      usage: [
        { agent: 'impl', costUsd: 0.5, tokens: 20_000 },
        { agent: 'impl', costUsd: null, tokens: null },
        { agent: null, costUsd: 99, tokens: 99_000_000 },
      ],
      now: NOW,
    })
    expect(props).toMatchObject({ repositories: '2-5', sessions_last_day: '1', tickets_plan: '2-5', tickets_implement: '0', cost_impl: '0.10-1', tokens_impl: '10k-100k', cost_plan: '0', tokens_revise: '0' })
  })
})
