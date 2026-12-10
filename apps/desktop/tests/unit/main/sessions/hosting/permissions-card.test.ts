import { describe, expect, it, vi } from 'vitest'
import { createPermissionBroker } from '@/main/sessions/hosting/permissions'
import { flowPolicy, flowToolName, type FlowCardTool } from '@/main/sessions/hosting/flow-policy'
import { pathOps } from '@/main/platform/paths'
import type { PermissionResult } from '@/main/platform/sdk'
import type { CardDecision } from '@/utils/flow/cards'
import { epicProposal, oneTicket } from '../../../../fixtures/scope/proposal'

const READING = flowToolName('confirm_reading')
const BUILD = flowToolName('propose_build')
const PROPOSE = flowToolName('propose_tickets')

const reading = { idea: 'Pin sessions.', purpose: 'Find them fast.', affected: 'Everyone.', touches: ['Sidebar'], ambiguities: [] }
const majorBuild = { major: true, why: 'Data model.', components: [{ name: 'Store', role: 'Holds pins.' }], dataFlow: 'Menu to store.', tradeOffs: [{ choice: 'Local', because: 'Simple.' }] }
const minorBuild = { major: false, why: 'One line.' }

const cards: Record<string, FlowCardTool> = { [READING]: { kind: 'reading' }, [BUILD]: { kind: 'build' }, [PROPOSE]: { kind: 'proposal' } }

function setup() {
  const onCardApproved = vi.fn()
  const broker = createPermissionBroker({ now: () => 0, onChange: () => undefined, onCardApproved, cards })
  const ask = (tool: string, input: Record<string, unknown>): Promise<PermissionResult | null> => broker.canUseTool(tool, input, { signal: new AbortController().signal, toolUseID: 't1', requestId: 'r1' })
  return { broker, ask, onCardApproved }
}

describe('answerCard', () => {
  it.each([
    ['a reading', READING, reading],
    ['a major build', BUILD, majorBuild],
    ['a proposal', PROPOSE, oneTicket()],
  ])('allows the call and opens the gate once when %s is approved', async (_name, tool, input) => {
    const { broker, ask, onCardApproved } = setup()
    const result = ask(tool, input)
    const [pending] = broker.pending()
    expect(broker.answerCard(pending?.permissionId ?? '', { kind: 'approve' })).toEqual({ ok: true })
    await expect(result).resolves.toMatchObject({ behavior: 'allow' })
    expect(onCardApproved).toHaveBeenCalledTimes(1)
    expect(onCardApproved).toHaveBeenCalledWith({ card: { kind: pending?.interaction?.kind, input }, overruled: false })
  })

  it('treats overruling a major build as an approval that is marked overruled', async () => {
    const { broker, ask, onCardApproved } = setup()
    const result = ask(BUILD, majorBuild)
    expect(broker.answerCard(broker.pending()[0]?.permissionId ?? '', { kind: 'overrule' })).toEqual({ ok: true })
    await expect(result).resolves.toMatchObject({ behavior: 'allow' })
    expect(onCardApproved).toHaveBeenCalledWith(expect.objectContaining({ overruled: true }))
  })

  it.each([
    ['overruling a build that is not major', BUILD, minorBuild, { kind: 'overrule' }, 'major: true'],
    ['correcting a reading', READING, reading, { kind: 'keep-editing', feedback: 'Wrong scope.' }, 'confirm_reading'],
    ['keep editing a build', BUILD, majorBuild, { kind: 'keep-editing', feedback: 'Add a diagram.' }, 'propose_build'],
    ['a recut', PROPOSE, epicProposal(), { kind: 'recut', shape: 'one-ticket' }, 'one ticket'],
    ['keep editing a proposal', PROPOSE, epicProposal(), { kind: 'keep-editing', feedback: 'Split it.' }, 'propose_tickets'],
  ] as const)('denies the call without opening the gate on %s', async (_name, tool, input, decision, mention) => {
    const { broker, ask, onCardApproved } = setup()
    const result = ask(tool, input)
    expect(broker.answerCard(broker.pending()[0]?.permissionId ?? '', decision)).toEqual({ ok: true })
    await expect(result).resolves.toMatchObject({ behavior: 'deny', message: expect.stringContaining(mention) as string })
    expect(onCardApproved).not.toHaveBeenCalled()
  })

  it.each([
    ['overruling a reading', READING, reading, { kind: 'overrule' }],
    ['a recut of a build', BUILD, majorBuild, { kind: 'recut', shape: 'epic' }],
    ['overruling a proposal', PROPOSE, oneTicket(), { kind: 'overrule' }],
  ] as const)('refuses %s as not allowed and leaves the card waiting', (_name, tool, input, decision: CardDecision) => {
    const { broker, ask } = setup()
    void ask(tool, input)
    expect(broker.answerCard(broker.pending()[0]?.permissionId ?? '', decision)).toEqual({ ok: false, kind: 'decision-not-allowed' })
    expect(broker.pending()).toHaveLength(1)
  })

  it('reports an unknown id and a prompt that is not a card', () => {
    const { broker } = setup()
    expect(broker.answerCard('missing', { kind: 'approve' })).toEqual({ ok: false, kind: 'unknown-permission' })
    void broker.canUseTool('AskUserQuestion', { questions: [] }, { signal: new AbortController().signal, toolUseID: 't2', requestId: 'r2' })
    expect(broker.answerCard(broker.pending()[0]?.permissionId ?? '', { kind: 'approve' })).toEqual({ ok: false, kind: 'not-a-card' })
  })
})

describe('flowPolicy cards', () => {
  const settled = { build: null as string | null }
  const withCards: Record<string, FlowCardTool> = { ...cards, [BUILD]: { kind: 'build', ready: () => settled.build } }
  const policy = flowPolicy({ cwd: '/work', writePaths: [], toolNames: ['confirm_reading', 'propose_build', 'propose_tickets'], pauseToolNames: ['confirm_reading', 'propose_build', 'propose_tickets'], cards: withCards, pathOps })

  it.each([
    ['a reading', READING, reading],
    ['a build', BUILD, minorBuild],
    ['a proposal', PROPOSE, oneTicket()],
  ])('asks when %s is valid', (_name, tool, input) => {
    expect(policy(tool, input)).toEqual({ kind: 'ask', protectedPath: null })
  })

  it.each([
    ['a reading without a purpose', READING, { ...reading, purpose: '' }, 'confirm_reading'],
    ['a major build without detail', BUILD, { major: true, why: 'Big.' }, 'propose_build'],
    ['an invalid proposal', PROPOSE, epicProposal({ order: ['T3', 'T2'] }), 'order'],
  ])('denies %s with what is wrong', (_name, tool, input, mention) => {
    expect(policy(tool, input)).toMatchObject({ kind: 'deny', message: expect.stringContaining(mention) as string })
  })

  it('denies with the refusal when the step is not ready', () => {
    settled.build = 'Confirm the reading first.'
    expect(policy(BUILD, minorBuild)).toEqual({ kind: 'deny', message: 'Confirm the reading first.' })
    settled.build = null
  })

  it('denies when the flow does not declare the tool', () => {
    const bare = flowPolicy({ cwd: '/work', writePaths: [], toolNames: [], pauseToolNames: [], pathOps })
    expect(bare(PROPOSE, oneTicket())).toMatchObject({ kind: 'deny' })
  })
})
