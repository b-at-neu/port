import { describe, expect, it } from 'vitest'
import { createScopeGate, type ScopeGate } from '@/main/features/flow/scope/gate'
import { parseTicketKey, ticketKey } from '@/utils/tickets/key'
import type { MockupSet } from '@/utils/scope/mockups'
import type { TicketProposal } from '@/utils/scope/proposal'
import { epicProposal, oneTicket } from '../../../../../fixtures/scope/proposal'

const keys = { parse: (value: string) => parseTicketKey('#', value), render: (number: number) => ticketKey('#', number) }
const fresh = (seed: unknown = null): ScopeGate => createScopeGate(keys, seed)
const restore = (gate: ScopeGate): ScopeGate => fresh(JSON.parse(JSON.stringify(gate.snapshot())))

const input = { major: false, why: 'One line.' }
const mockups: MockupSet = { setId: 'a', mockups: [{ label: 'Export', refs: ['T1'], light: { file: 'a-light.png', image: 'data:light' }, dark: { file: 'a-dark.png', image: 'data:dark' } }] }
const uiProposal = (): TicketProposal => oneTicket({ tickets: [{ ...oneTicket().tickets[0], ref: 'T1', ui: true, mockups: ['Export'] } as TicketProposal['tickets'][number]] })

const reading = (): ScopeGate => {
  const gate = fresh()
  gate.confirmReading()
  return gate
}
const built = (): ScopeGate => {
  const gate = reading()
  gate.settleBuild(input, false)
  return gate
}
const approved = (proposal: TicketProposal = epicProposal()): ScopeGate => {
  const gate = built()
  gate.approve(proposal)
  return gate
}
const midWrite = (): ScopeGate => {
  const gate = approved(oneTicket({ existing: [{ key: '#12', action: 'update', why: 'Same request.', title: 'Better title' }] }))
  gate.record({ kind: 'create', ref: 'T1' }, { ok: true, number: 100 })
  gate.record({ kind: 'update', key: '#12' }, { ok: true, number: null })
  return gate
}
const linked = (): ScopeGate => {
  const gate = approved()
  for (const [index, ref] of ['T1', 'T2', 'T3'].entries()) gate.record({ kind: 'create', ref }, { ok: true, number: 100 + index })
  gate.record({ kind: 'link', parent: 'T1', child: 'T2' }, { ok: true, number: 0 })
  gate.record({ kind: 'block', blocked: 'T3', by: 'T2' }, { ok: true, number: 0 })
  return gate
}

describe('scope gate snapshot round trips', () => {
  it.each<[string, () => ScopeGate]>([
    ['fresh', () => fresh()],
    ['reading only', reading],
    ['build approved', () => {
      const gate = reading()
      gate.settleBuild({ major: true, why: 'Big.', components: [{ name: 'A', role: 'B' }], dataFlow: 'A to B', tradeOffs: [{ choice: 'X', because: 'Y' }] }, false)
      return gate
    }],
    ['build skipped', built],
    ['mockups approved', () => {
      const gate = built()
      gate.approveMockups(mockups)
      return gate
    }],
    ['proposal approved with publish', () => {
      const gate = built()
      gate.approveMockups(mockups)
      gate.approve(uiProposal())
      gate.recordPublished([{ label: 'Export', url: 'https://example.test/a.png', darkUrl: 'https://example.test/a-dark.png' }])
      return gate
    }],
    ['mid-write', midWrite],
    ['links and blockers', linked],
    ['halted', () => {
      const gate = approved(oneTicket())
      gate.record({ kind: 'create', ref: 'T1' }, { ok: false, reason: 'may exist' })
      return gate
    }],
  ])('%s restores to the same snapshot', (_name, make) => {
    const gate = make()
    expect(restore(gate).snapshot()).toEqual(gate.snapshot())
  })

  it('keeps the check results of a published proposal', () => {
    const gate = built()
    gate.approveMockups(mockups)
    gate.approve(uiProposal())
    gate.recordPublished([{ label: 'Export', url: 'https://example.test/a.png', darkUrl: 'https://example.test/a-dark.png' }])
    expect(restore(gate).check({ kind: 'create', ref: 'T1' })).toEqual(gate.check({ kind: 'create', ref: 'T1' }))
  })

  it('never keeps image data', () => {
    const gate = built()
    gate.approveMockups(mockups)
    expect(JSON.stringify(gate.snapshot())).not.toContain('data:')
  })

  it('needs a publish until the urls are recorded, and not once stopped', () => {
    const gate = built()
    gate.approveMockups(mockups)
    gate.approve(uiProposal())
    expect(restore(gate).needsPublish()).toBe(true)
    gate.halt('no push access')
    expect(restore(gate).needsPublish()).toBe(false)
  })
})

describe('scope gate done writes', () => {
  it('refuses a created ref again after a restore without halting', () => {
    const gate = restore(midWrite())
    expect(gate.check({ kind: 'create', ref: 'T1' })).toMatchObject({ ok: false, message: 'T1 is already created.' })
    expect(gate.summary('r').stopped).toBeNull()
  })

  it('refuses a repeat link, block and update', () => {
    const gate = restore(linked())
    expect(gate.check({ kind: 'link', parent: 'T1', child: 'T2' })).toMatchObject({ ok: false, message: 'T1 and T2 are already linked.' })
    expect(gate.check({ kind: 'block', blocked: 'T3', by: 'T2' })).toMatchObject({ ok: false, message: 'The blocked-by pair T3 and T2 is already recorded.' })
    expect(gate.check({ kind: 'link', parent: 'T1', child: 'T3' })).toMatchObject({ ok: true })
    expect(restore(midWrite()).check({ kind: 'update', key: '#12' })).toMatchObject({ ok: false, message: '#12 is already updated.' })
    expect(gate.summary('r').stopped).toBeNull()
  })
})

describe('scope gate malformed seeds', () => {
  const valid = (): Record<string, unknown> => JSON.parse(JSON.stringify(midWrite().snapshot())) as Record<string, unknown>
  const freshSnapshot = fresh().snapshot()

  it.each<[string, unknown]>([
    ['not an object', 'text'],
    ['an array', []],
    ['a wrong field type', { ...valid(), readingConfirmed: 'yes' }],
    ['a missing field', { ...valid(), stopped: undefined }],
    ['a negative key', { ...valid(), created: [['T1', -1]] }],
    ['a created ref outside the proposal', { ...valid(), created: [['T9', 100]] }],
    ['created without a proposal', { ...freshSnapshot, created: [['T1', 100]] }],
    ['links without a proposal', { ...freshSnapshot, links: [{ kind: 'link', first: 1, second: 2 }] }],
    ['an invalid proposal', { ...valid(), proposal: { shape: 'one-ticket' } }],
    ['an invalid build', { ...valid(), build: { kind: 'approved', input: { major: true, why: 'x' } } }],
  ])('%s gives a fresh gate', (_name, seed) => {
    expect(fresh(seed).snapshot()).toEqual(freshSnapshot)
  })
})
