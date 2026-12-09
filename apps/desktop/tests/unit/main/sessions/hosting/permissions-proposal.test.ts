import { describe, expect, it, vi } from 'vitest'
import { createPermissionBroker } from '@/main/sessions/hosting/permissions'
import { flowPolicy, flowToolName } from '@/main/sessions/hosting/flow-policy'
import { pathOps } from '@/main/platform/paths'
import type { PermissionResult } from '@/main/platform/sdk'
import { epicProposal, oneTicket } from '../../../../fixtures/scope/proposal'

const PROPOSE = flowToolName('propose_tickets')

function setup() {
  const onProposalApproved = vi.fn()
  const broker = createPermissionBroker({ now: () => 0, onChange: () => undefined, onProposalApproved })
  const ask = (input: Record<string, unknown>): Promise<PermissionResult | null> => broker.canUseTool(PROPOSE, input, { signal: new AbortController().signal, toolUseID: 't1', requestId: 'r1' })
  return { broker, ask, onProposalApproved }
}

describe('answerProposal', () => {
  it('allows the call and opens the gate once on create', async () => {
    const { broker, ask, onProposalApproved } = setup()
    const proposal = oneTicket()
    const result = ask(proposal)
    const [pending] = broker.pending()
    expect(pending?.interaction).toMatchObject({ kind: 'proposal' })
    expect(broker.answerProposal(pending?.permissionId ?? '', { kind: 'create' })).toEqual({ ok: true })
    await expect(result).resolves.toMatchObject({ behavior: 'allow' })
    expect(onProposalApproved).toHaveBeenCalledTimes(1)
    expect(onProposalApproved).toHaveBeenCalledWith(proposal)
  })

  it.each([
    ['a recut', { kind: 'recut', shape: 'epic' } as const],
    ['keep editing', { kind: 'keep-editing', feedback: 'split the second part out' } as const],
  ])('denies the call without opening the gate on %s', async (_name, decision) => {
    const { broker, ask, onProposalApproved } = setup()
    const result = ask(epicProposal())
    const [pending] = broker.pending()
    expect(broker.answerProposal(pending?.permissionId ?? '', decision)).toEqual({ ok: true })
    await expect(result).resolves.toMatchObject({ behavior: 'deny' })
    expect(onProposalApproved).not.toHaveBeenCalled()
  })

  it('reports an unknown id and a prompt that is not a proposal', () => {
    const { broker } = setup()
    expect(broker.answerProposal('missing', { kind: 'create' })).toEqual({ ok: false, kind: 'unknown-permission' })
    void broker.canUseTool('AskUserQuestion', { questions: [] }, { signal: new AbortController().signal, toolUseID: 't2', requestId: 'r2' })
    const [pending] = broker.pending()
    expect(broker.answerProposal(pending?.permissionId ?? '', { kind: 'create' })).toEqual({ ok: false, kind: 'not-a-proposal' })
  })
})

describe('flowPolicy propose_tickets', () => {
  const policy = flowPolicy({ cwd: '/work', writePaths: [], toolNames: ['propose_tickets'], pauseToolNames: ['propose_tickets'], pathOps })

  it('asks when the proposal is valid', () => {
    expect(policy(PROPOSE, oneTicket())).toEqual({ kind: 'ask', protectedPath: null })
  })

  it('denies an invalid proposal with what is wrong', () => {
    expect(policy(PROPOSE, epicProposal({ order: ['T3', 'T2'] }))).toMatchObject({ kind: 'deny', message: expect.stringContaining('order') as string })
  })

  it('denies when the flow does not declare the tool', () => {
    const bare = flowPolicy({ cwd: '/work', writePaths: [], toolNames: [], pauseToolNames: [], pathOps })
    expect(bare(PROPOSE, oneTicket())).toMatchObject({ kind: 'deny' })
  })
})
