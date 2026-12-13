import { describe, expect, it } from 'vitest'
import { createScopeGate } from '@/main/features/flow/scope/gate'
import type { ScopeGate, ScopeOp } from '@/main/features/flow/scope/gate'
import type { MockupEntry } from '@/utils/scope/mockups'
import type { BuildInput } from '@/utils/scope/steps'
import { epicProposal, oneTicket, ticket } from '../../../../../fixtures/scope/proposal'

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

const major: BuildInput = { major: true, why: 'Touches the data model.', components: [{ name: 'Gate', role: 'Orders steps.' }], dataFlow: 'Card to gate.', tradeOffs: [{ choice: 'In memory', because: 'Simple.' }] }
const minor: BuildInput = { major: false, why: 'A one-line fix.' }

describe('scope gate steps', () => {
  const settled = (steps: readonly ('reading' | 'major' | 'minor' | 'overruled')[]): ScopeGate => {
    const gate = createScopeGate(keys)
    if (steps.includes('reading')) gate.confirmReading()
    if (steps.includes('major')) gate.settleBuild(major, false)
    if (steps.includes('minor')) gate.settleBuild(minor, false)
    if (steps.includes('overruled')) gate.settleBuild(major, true)
    return gate
  }

  it.each([
    ['nothing settled', [], 'Confirm the reading first', 'Confirm the reading first'],
    ['only the reading', ['reading'], null, 'Settle the build step first'],
    ['a skipped build', ['reading', 'minor'], null, null],
    ['an approved build', ['reading', 'major'], null, null],
  ] as const)('refuses build then tickets with %s', (_name, steps, build, tickets) => {
    const gate = settled(steps)
    const expected = (message: string | null): unknown => (message === null ? null : expect.stringContaining(message) as unknown)
    expect(gate.stepRefusal('build')).toEqual(expected(build))
    expect(gate.stepRefusal('tickets')).toEqual(expected(tickets))
  })

  it.each([
    ['approves a major build', major, false, { outcome: 'approved', note: null }],
    ['skips a build that is not major with its reason', minor, false, { outcome: 'skipped', note: 'A one-line fix.' }],
    ['skips a major build the operator overruled', major, true, { outcome: 'skipped', note: 'The operator ruled it not major.' }],
  ])('%s', (_name, input, overruled, expected) => {
    const gate = createScopeGate(keys)
    gate.settleBuild(input, overruled)
    expect(gate.stepResult('build')).toMatchObject({ step: 'build', ...expected })
  })

  it('keeps the build step settled when the reading is confirmed again', () => {
    const gate = settled(['reading', 'major'])
    gate.confirmReading()
    expect(gate.stepRefusal('tickets')).toBeNull()
  })

  it.each([
    ['an approved build', false, true],
    ['an overruled build', true, false],
  ])('writes the build section into the epic only for %s', (_name, overruled, carries) => {
    const gate = createScopeGate(keys)
    gate.settleBuild(major, overruled)
    gate.approve(epicProposal())
    const epic = gate.check({ kind: 'create', ref: 'T1' })
    expect(epic.ok && epic.granted.body.includes('## Build proposal')).toBe(carries)
    create(gate, ['T1'])
    const child = gate.check({ kind: 'create', ref: 'T2' })
    expect(child.ok && child.granted.body.includes('## Build proposal')).toBe(false)
  })

  it('writes the build section into a one-ticket proposal', () => {
    const gate = createScopeGate(keys)
    gate.settleBuild(major, false)
    gate.approve(oneTicket())
    const check = gate.check({ kind: 'create', ref: 'T1' })
    expect(check.ok && check.granted.body.includes('## Build proposal')).toBe(true)
  })
})

describe('scope gate mockups', () => {
  const shot = (label: string): MockupEntry => ({ label, refs: [], light: { file: `${label}.png`, image: 'data:image/png;base64,AA==' }, dark: { file: `${label}-dark.png`, image: 'data:image/png;base64,AB==' } })
  const uiProposal = (mockups: string[]) => oneTicket({ tickets: [ticket({ ref: 'T1', ui: true, mockups })] })
  const body = (gate: ScopeGate): string => {
    const check = gate.check({ kind: 'create', ref: 'T1' })
    return check.ok ? check.granted.body : ''
  }

  it('refuses the mockups step until the build step is settled', () => {
    const gate = createScopeGate(keys)
    gate.confirmReading()
    expect(gate.stepRefusal('mockups')).toContain('Settle the build step first')
    gate.settleBuild(minor, false)
    expect(gate.stepRefusal('mockups')).toBeNull()
  })

  it('refuses a proposal that names a mockup nobody approved', () => {
    const gate = createScopeGate(keys)
    expect(gate.mockupRefusal(uiProposal(['A']))).toContain('"A"')
    gate.approveMockups({ setId: 's', mockups: [shot('A')] })
    expect(gate.mockupRefusal(uiProposal(['A']))).toBeNull()
  })

  it('writes only the named mockups into a slice and every published one into the epic', () => {
    const urls = [{ label: 'A', url: 'https://x.test/a.png', darkUrl: 'https://x.test/a-dark.png' }, { label: 'B', url: 'https://x.test/b.png', darkUrl: 'https://x.test/b-dark.png' }]
    const slice = createScopeGate(keys)
    slice.approve(uiProposal(['A']))
    slice.recordPublished(urls)
    expect(body(slice)).toContain('a.png')
    expect(body(slice)).not.toContain('b.png')

    const epic = createScopeGate(keys)
    epic.approve(epicProposal())
    epic.recordPublished(urls)
    const check = epic.check({ kind: 'create', ref: 'T1' })
    expect(check.ok && check.granted.body.includes('b.png')).toBe(true)
  })

  it('publishes nothing for a proposal that names no mockup', () => {
    const gate = createScopeGate(keys)
    gate.approveMockups({ setId: 's', mockups: [shot('A')] })
    gate.approve(oneTicket())
    expect(gate.mockupsToPublish()).toEqual([])
  })

  it('refuses every write after a halt', () => {
    const gate = createScopeGate(keys)
    gate.approve(oneTicket())
    gate.halt('Publishing the mockups failed.')
    expect(gate.check({ kind: 'create', ref: 'T1' }).ok).toBe(false)
  })
})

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
