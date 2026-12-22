import { describe, expect, it, vi } from 'vitest'
import { createPermissionBroker } from '@/main/sessions/hosting/permissions'
import { flowPolicy, flowToolName, type FlowCardTool } from '@/main/sessions/hosting/flow-policy'
import { pathOps } from '@/main/platform/paths'
import type { PermissionResult } from '@/main/platform/sdk'
import type { PreparedCard } from '@/types/flow'
import type { CardDecision } from '@/utils/flow/cards'
import { epicProposal, oneTicket } from '../../../../fixtures/scope/proposal'

const READING = flowToolName('confirm_reading')
const BUILD = flowToolName('propose_build')
const PROPOSE = flowToolName('propose_tickets')

const reading = { idea: 'Pin sessions.', purpose: 'Find them fast.', affected: 'Everyone.', touches: ['Sidebar'], ambiguities: [] }
const majorBuild = { major: true, why: 'Data model.', components: [{ name: 'Store', role: 'Holds pins.' }], dataFlow: 'Menu to store.', tradeOffs: [{ choice: 'Local', because: 'Simple.' }] }
const minorBuild = { major: false, why: 'One line.' }

const NOTES = flowToolName('propose_release_notes')
const draft = { notes: '- draft' }

const PRESENT_PLAN = 'mcp__port__present_plan'
const planDraft = { plan: '## Overview\n\n- Do it.' }

const cards: Record<string, FlowCardTool> = { [READING]: { kind: 'reading' }, [BUILD]: { kind: 'build' }, [PROPOSE]: { kind: 'proposal' }, [NOTES]: { kind: 'release-notes' }, [PRESENT_PLAN]: { kind: 'plan-review' } }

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

  it('allows a publish with the operator notes and opens the gate with them', async () => {
    const { broker, ask, onCardApproved } = setup()
    const result = ask(NOTES, draft)
    expect(broker.answerCard(broker.pending()[0]?.permissionId ?? '', { kind: 'publish', notes: '- edited' })).toEqual({ ok: true })
    await expect(result).resolves.toMatchObject({ behavior: 'allow', updatedInput: { notes: '- edited' } })
    expect(onCardApproved).toHaveBeenCalledWith({ card: { kind: 'release-notes', input: { notes: '- edited' } }, overruled: false })
  })

  it('denies keep editing on release notes, naming the tool', async () => {
    const { broker, ask, onCardApproved } = setup()
    const result = ask(NOTES, draft)
    expect(broker.answerCard(broker.pending()[0]?.permissionId ?? '', { kind: 'keep-editing', feedback: 'Shorter.' })).toEqual({ ok: true })
    await expect(result).resolves.toMatchObject({ behavior: 'deny', message: expect.stringContaining('propose_release_notes') as string })
    expect(onCardApproved).not.toHaveBeenCalled()
  })

  it.each([
    ['approving release notes', NOTES, draft, { kind: 'approve' }],
    ['publishing a proposal', PROPOSE, oneTicket(), { kind: 'publish', notes: 'x' }],
  ] as const)('refuses %s as not allowed', (_name, tool, input, decision: CardDecision) => {
    const { broker, ask } = setup()
    void ask(tool, input)
    expect(broker.answerCard(broker.pending()[0]?.permissionId ?? '', decision)).toEqual({ ok: false, kind: 'decision-not-allowed' })
  })

  it('allows an approved plan review and opens the gate once', async () => {
    const { broker, ask, onCardApproved } = setup()
    const result = ask(PRESENT_PLAN, planDraft)
    expect(broker.answerCard(broker.pending()[0]?.permissionId ?? '', { kind: 'approve' })).toEqual({ ok: true })
    await expect(result).resolves.toMatchObject({ behavior: 'allow' })
    expect(onCardApproved).toHaveBeenCalledTimes(1)
    expect(onCardApproved).toHaveBeenCalledWith({ card: { kind: 'plan-review', input: planDraft }, overruled: false })
  })

  it('denies requested changes on a plan review with the feedback, naming the tool', async () => {
    const { broker, ask, onCardApproved } = setup()
    const result = ask(PRESENT_PLAN, planDraft)
    expect(broker.answerCard(broker.pending()[0]?.permissionId ?? '', { kind: 'keep-editing', feedback: 'Split the migration.' })).toEqual({ ok: true })
    await expect(result).resolves.toMatchObject({ behavior: 'deny', message: expect.stringMatching(/Split the migration\.[\s\S]*present_plan/) as string })
    expect(onCardApproved).not.toHaveBeenCalled()
  })

  it.each([
    ['a recut', { kind: 'recut', shape: 'epic' }],
    ['a publish', { kind: 'publish', notes: 'x' }],
    ['an overrule', { kind: 'overrule' }],
  ] as const)('refuses %s of a plan review as not allowed', (_name, decision: CardDecision) => {
    const { broker, ask } = setup()
    void ask(PRESENT_PLAN, planDraft)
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

describe('prepared cards', () => {
  const MOCKUPS = flowToolName('show_mockups')
  const html = { mockups: [{ label: 'A', html: '<p>a</p>', refs: [] }] }
  const ask = (): { kind: 'ask'; protectedPath: null } => ({ kind: 'ask', protectedPath: null })
  const set = { setId: 's1', mockups: [{ label: 'A', refs: [], light: { file: 's1-1-light.png', image: 'data:image/png;base64,AA==' }, dark: { file: 's1-1-dark.png', image: 'data:image/png;base64,AB==' } }] }

  function prepared(prepare: (input: unknown, signal: AbortSignal) => Promise<PreparedCard>) {
    const onCardApproved = vi.fn()
    const broker = createPermissionBroker({ now: () => 0, onChange: () => undefined, onCardApproved, policy: ask, cards: { [MOCKUPS]: { kind: 'mockups', prepare } } })
    const controller = new AbortController()
    const result = broker.canUseTool(MOCKUPS, html, { signal: controller.signal, toolUseID: 't1', requestId: 'r1' })
    return { broker, result, controller, onCardApproved }
  }

  it('opens the prepared card, not the raw input, and approves it', async () => {
    const { broker, result, onCardApproved } = prepared(() => Promise.resolve({ ok: true, card: { kind: 'mockups', input: set } }))
    await vi.waitFor(() => expect(broker.pending()).toHaveLength(1))
    expect(broker.pending()[0]?.interaction).toEqual({ kind: 'mockups', input: set })
    expect(broker.answerCard(broker.pending()[0]?.permissionId ?? '', { kind: 'approve' })).toEqual({ ok: true })
    await expect(result).resolves.toMatchObject({ behavior: 'allow' })
    expect(onCardApproved).toHaveBeenCalledWith({ card: { kind: 'mockups', input: set }, overruled: false })
  })

  it.each([
    ['a failed preparation', () => Promise.resolve({ ok: false, message: 'Capture failed.' } as const), 'Capture failed.'],
    ['a rejected preparation', () => Promise.reject(new Error('boom')), ''],
  ])('denies without opening a card on %s', async (_name, prepare, message) => {
    const { broker, result } = prepared(prepare)
    await expect(result).resolves.toMatchObject({ behavior: 'deny', message: expect.stringContaining(message) as string })
    expect(broker.pending()).toHaveLength(0)
  })

  it('denies without opening a card when the call is aborted while preparing', async () => {
    const { broker, result, controller } = prepared(() => new Promise<PreparedCard>(() => undefined))
    controller.abort()
    await expect(result).resolves.toMatchObject({ behavior: 'deny' })
    expect(broker.pending()).toHaveLength(0)
  })

  it('resolves allow immediately without opening a card when the prepared result carries allowed', async () => {
    const { broker, result, onCardApproved } = prepared(() => Promise.resolve({ ok: true, card: { kind: 'mockups', input: set }, allowed: true }))
    await expect(result).resolves.toMatchObject({ behavior: 'allow' })
    expect(broker.pending()).toHaveLength(0)
    expect(onCardApproved).not.toHaveBeenCalled()
  })

  it('denies input that does not validate before preparing', async () => {
    const prepare = vi.fn()
    const broker = createPermissionBroker({ now: () => 0, onChange: () => undefined, onCardApproved: vi.fn(), policy: ask, cards: { [MOCKUPS]: { kind: 'mockups', prepare } } })
    const result = await broker.canUseTool(MOCKUPS, { mockups: [] }, { signal: new AbortController().signal, toolUseID: 't1', requestId: 'r1' })
    expect(result).toMatchObject({ behavior: 'deny' })
    expect(prepare).not.toHaveBeenCalled()
  })
})

describe('flowPolicy cards', () => {
  const settled = { build: null as string | null }
  const withCards: Record<string, FlowCardTool> = { ...cards, [BUILD]: { kind: 'build', ready: () => settled.build } }
  const policy = flowPolicy({ cwd: '/work', writePaths: [], toolNames: ['confirm_reading', 'propose_build', 'propose_tickets', 'propose_release_notes'], pauseToolNames: ['confirm_reading', 'propose_build', 'propose_tickets', 'propose_release_notes'], cards: withCards, pathOps })

  it.each([
    ['a reading', READING, reading],
    ['a build', BUILD, minorBuild],
    ['a proposal', PROPOSE, oneTicket()],
    ['release notes', NOTES, draft],
  ])('asks when %s is valid', (_name, tool, input) => {
    expect(policy(tool, input)).toEqual({ kind: 'ask', protectedPath: null })
  })

  it.each([
    ['a reading without a purpose', READING, { ...reading, purpose: '' }, 'confirm_reading'],
    ['a major build without detail', BUILD, { major: true, why: 'Big.' }, 'propose_build'],
    ['an invalid proposal', PROPOSE, epicProposal({ order: ['T3', 'T2'] }), 'order'],
    ['blank release notes', NOTES, { notes: '  ' }, 'notes'],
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
