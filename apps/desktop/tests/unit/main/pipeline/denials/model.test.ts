import { describe, expect, it } from 'vitest'
import { ledgerView, recordHit, seedLedger } from '@/main/pipeline/denials/model'
import { RECENT_HIT_LIMIT } from '@/utils/pipeline/denial-ledger'
import type { DenialHit } from '@/utils/pipeline/denial-ledger'
import type { RepoId } from '@/utils/repos'
import { runOf, ticketOf } from '../../../../support/tickets'

const RULE = 'Bash(curl *)'

function hitAt(minute: number, overrides: Partial<DenialHit> = {}): DenialHit {
  return { at: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(), toolName: 'Bash', inputSummary: `curl ${String(minute)}`, agent: 'impl', number: 7, ...overrides }
}

describe('recordHit', () => {
  it('creates an entry at one with first and last seen at the hit', () => {
    const entry = recordHit(undefined, RULE, hitAt(1))[RULE]
    expect(entry).toMatchObject({ rule: RULE, count: 1, firstSeenAt: hitAt(1).at, lastSeenAt: hitAt(1).at, inputSummary: 'curl 1' })
    expect(entry?.recent).toEqual([hitAt(1)])
  })

  it('counts a second hit on the same rule and moves last seen', () => {
    const entry = recordHit(recordHit(undefined, RULE, hitAt(1)), RULE, hitAt(2, { agent: 'plan', number: 9 }))[RULE]
    expect(entry).toMatchObject({ count: 2, firstSeenAt: hitAt(1).at, lastSeenAt: hitAt(2).at, agent: 'plan', number: 9, inputSummary: 'curl 2' })
  })

  it('gives a different rule its own entry', () => {
    const entries = recordHit(recordHit(undefined, RULE, hitAt(1)), 'WebFetch', hitAt(2, { toolName: 'WebFetch' }))
    expect(Object.keys(entries).sort()).toEqual(['Bash(curl *)', 'WebFetch'])
    expect(entries[RULE]?.count).toBe(1)
  })

  it('keeps the newest latest fields when an older hit arrives', () => {
    const entry = recordHit(recordHit(undefined, RULE, hitAt(5)), RULE, hitAt(1))[RULE]
    expect(entry).toMatchObject({ count: 2, firstSeenAt: hitAt(1).at, lastSeenAt: hitAt(5).at, inputSummary: 'curl 5' })
    expect(entry?.recent.map((hit) => hit.at)).toEqual([hitAt(1).at, hitAt(5).at])
  })

  it('caps the recent hits while the count keeps growing', () => {
    let entries = recordHit(undefined, RULE, hitAt(0))
    for (let minute = 1; minute < 12; minute++) entries = recordHit(entries, RULE, hitAt(minute))
    const entry = entries[RULE]
    expect(entry?.count).toBe(12)
    expect(entry?.recent).toHaveLength(RECENT_HIT_LIMIT)
    expect(entry?.recent[0]).toEqual(hitAt(2))
    expect(entry?.recent.at(-1)).toEqual(hitAt(11))
  })
})

describe('seedLedger', () => {
  const ONE = 'a/one' as RepoId
  const TWO = 'b/two' as RepoId
  const denial = (id: string, minute: number, rule = RULE) => ({ id, toolName: 'Bash', inputSummary: `curl ${String(minute)}`, rule, at: hitAt(minute).at })

  it('counts each run denial once across runs and repositories and stamps seededAt', () => {
    const tickets = [
      ticketOf({ repo: ONE, runs: [runOf({ denials: [denial('d1', 1), denial('d2', 3)] }), runOf({ id: 'run-2', agent: 'plan', item: { kind: 'issue', number: 12 }, denials: [denial('d3', 2)] })] }),
      ticketOf({ repo: TWO, runs: [runOf({ denials: [denial('d4', 4, 'WebFetch')] })] }),
    ]
    const file = seedLedger(tickets, '2026-02-01T00:00:00.000Z')
    expect(file.seededAt).toBe('2026-02-01T00:00:00.000Z')
    expect(file.repositories[ONE]?.[RULE]).toMatchObject({ count: 3, firstSeenAt: hitAt(1).at, lastSeenAt: hitAt(3).at, agent: 'impl', number: 843 })
    expect(file.repositories[TWO]?.['WebFetch']?.count).toBe(1)
  })

  it('seeds an empty ledger from tickets with no denials', () => {
    expect(seedLedger([ticketOf({ runs: [runOf()] })], '2026-02-01T00:00:00.000Z').repositories).toEqual({})
  })
})

describe('ledgerView', () => {
  it('orders repositories by id and entries newest first', () => {
    let b = recordHit(undefined, 'old', hitAt(1))
    b = recordHit(b, 'new', hitAt(9))
    const view = ledgerView({ version: 1, seededAt: null, repositories: { ['z/last' as RepoId]: b, ['a/first' as RepoId]: b } })
    expect(view.map((repo) => repo.repoId)).toEqual(['a/first', 'z/last'])
    expect(view[0]?.entries.map((entry) => entry.rule)).toEqual(['new', 'old'])
  })
})
