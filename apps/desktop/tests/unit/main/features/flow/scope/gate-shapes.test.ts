import { describe, expect, it } from 'vitest'
import { createScopeGate } from '@/main/features/flow/scope/gate'
import type { ScopeGate, ScopeOp } from '@/main/features/flow/scope/gate'
import type { BuildInput } from '@/utils/scope/steps'
import { ticketSet } from '../../../../../fixtures/scope/proposal'

const keys = {
  parse: (text: string): number | null => {
    const match = /^#?(\d+)$/.exec(text)
    return match?.[1] === undefined ? null : Number(match[1])
  },
  render: (number: number): string => `#${String(number)}`,
}

const major: BuildInput = { major: true, why: 'Touches the data model.', components: [{ name: 'Gate', role: 'Orders steps.' }], dataFlow: 'Card to gate.', tradeOffs: [{ choice: 'In memory', because: 'Simple.' }] }

function create(gate: ScopeGate, refs: readonly string[]): void {
  refs.forEach((ref, index) => {
    const op: ScopeOp = { kind: 'create', ref }
    expect(gate.check(op).ok).toBe(true)
    gate.record(op, { ok: true, number: 100 + index })
  })
}

describe('scope gate with a tickets proposal', () => {
  it('creates the set in order, grants every blocked-by pair and no link', () => {
    const gate = createScopeGate(keys)
    gate.approve(ticketSet())
    expect(gate.check({ kind: 'create', ref: 'T3' }).ok).toBe(false)
    create(gate, ['T1', 'T2', 'T3'])
    expect(gate.check({ kind: 'block', blocked: 'T2', by: 'T1' })).toMatchObject({ ok: true, granted: { first: 101, second: 100 } })
    expect(gate.check({ kind: 'block', blocked: 'T3', by: 'T1' })).toMatchObject({ ok: true, granted: { first: 102, second: 100 } })
    expect(gate.check({ kind: 'block', blocked: 'T3', by: 'T2' })).toMatchObject({ ok: true, granted: { first: 102, second: 101 } })
    expect(gate.check({ kind: 'link', parent: 'T1', child: 'T2' }).ok).toBe(false)
  })

  it('summarises every ticket as not an epic', () => {
    const gate = createScopeGate(keys)
    gate.approve(ticketSet())
    create(gate, ['T1', 'T2', 'T3'])
    expect(gate.summary('r1').created).toEqual([
      { key: '#100', title: 'Title T1', epic: false },
      { key: '#101', title: 'Title T2', epic: false },
      { key: '#102', title: 'Title T3', epic: false },
    ])
  })

  it('writes an approved major build into every ticket', () => {
    const gate = createScopeGate(keys)
    gate.settleBuild(major, false)
    gate.approve(ticketSet())
    for (const ref of ['T1', 'T2', 'T3']) {
      const check = gate.check({ kind: 'create', ref })
      expect(check.ok && check.granted.body.includes('## Build proposal')).toBe(true)
      gate.record({ kind: 'create', ref }, { ok: true, number: 100 })
    }
  })
})
