import { describe, expect, it } from 'vitest'
import { createScopeGate } from '@/main/features/flow/scope/gate'
import type { ScopeGate, ScopeOp } from '@/main/features/flow/scope/gate'
import { epicProposal, oneTicket } from '../../../../../fixtures/scope/proposal'

const keys = {
  parse: (text: string): number | null => {
    const match = /^#?(\d+)$/.exec(text)
    return match?.[1] === undefined ? null : Number(match[1])
  },
  render: (number: number): string => `#${String(number)}`,
}

function approvedEpic(): ScopeGate {
  const gate = createScopeGate(keys)
  gate.approve(epicProposal())
  return gate
}

/** Creates the refs in order, recording each as the next issue number from 100. */
function create(gate: ScopeGate, refs: readonly string[]): void {
  refs.forEach((ref, index) => {
    const op: ScopeOp = { kind: 'create', ref }
    expect(gate.check(op).ok).toBe(true)
    gate.record(op, { ok: true, number: 100 + index })
  })
}

describe('scope gate', () => {
  it('refuses every write before approval', () => {
    const gate = createScopeGate(keys)
    expect(gate.check({ kind: 'create', ref: 'T1' }).ok).toBe(false)
  })

  it('grants a create with the approved title and body', () => {
    const gate = createScopeGate(keys)
    gate.approve(oneTicket())
    expect(gate.check({ kind: 'create', ref: 'T1' })).toMatchObject({ ok: true, granted: { title: 'Title T1' } })
  })

  it.each([
    ['a ref the proposal does not name', (gate: ScopeGate) => gate.check({ kind: 'create', ref: 'T9' })],
    ['a child before its epic', (gate: ScopeGate) => gate.check({ kind: 'create', ref: 'T2' })],
    ['an update nobody approved', (gate: ScopeGate) => gate.check({ kind: 'update', key: '#7' })],
    ['a link pair the proposal does not name', (gate: ScopeGate) => gate.check({ kind: 'link', parent: 'T1', child: 'T2' })],
  ])('refuses %s', (_name, attempt) => {
    expect(attempt(approvedEpic()).ok).toBe(false)
  })

  it('refuses creating the same ref twice', () => {
    const gate = approvedEpic()
    create(gate, ['T1'])
    expect(gate.check({ kind: 'create', ref: 'T1' }).ok).toBe(false)
  })

  it('refuses a child whose blocker is not created yet', () => {
    const gate = approvedEpic()
    create(gate, ['T1'])
    expect(gate.check({ kind: 'create', ref: 'T3' }).ok).toBe(false)
  })

  it('grants links and blocked-by pairs the proposal names, once their tickets exist', () => {
    const gate = approvedEpic()
    create(gate, ['T1', 'T2', 'T3'])
    expect(gate.check({ kind: 'link', parent: 'T1', child: 'T2' })).toMatchObject({ ok: true, granted: { first: 100, second: 101 } })
    expect(gate.check({ kind: 'block', blocked: 'T3', by: 'T2' })).toMatchObject({ ok: true, granted: { first: 102, second: 101 } })
    expect(gate.check({ kind: 'block', blocked: 'T2', by: 'T3' }).ok).toBe(false)
  })

  it('grants an approved update with its approved fields', () => {
    const gate = createScopeGate(keys)
    gate.approve(oneTicket({ existing: [{ key: '#12', action: 'update', why: 'Same.', body: 'New body' }] }))
    expect(gate.check({ kind: 'update', key: '12' })).toMatchObject({ ok: true, granted: { number: 12, title: null, body: 'New body' } })
  })

  it('refuses every later write once one fails', () => {
    const gate = approvedEpic()
    gate.record({ kind: 'create', ref: 'T1' }, { ok: false, reason: 'tracker said no' })
    expect(gate.check({ kind: 'create', ref: 'T2' }).ok).toBe(false)
    expect(gate.summary('r1').stopped).toEqual({ reason: 'tracker said no' })
  })

  it('summarises in proposal order and counts links', () => {
    const gate = approvedEpic()
    create(gate, ['T1', 'T2', 'T3'])
    gate.record({ kind: 'link', parent: 'T1', child: 'T2' }, { ok: true, number: null })
    expect(gate.summary('r1')).toEqual({
      repoId: 'r1',
      created: [
        { key: '#100', title: 'Title T1', epic: true },
        { key: '#101', title: 'Title T2', epic: false },
        { key: '#102', title: 'Title T3', epic: false },
      ],
      updated: [],
      linked: 1,
      stopped: null,
    })
  })
})
