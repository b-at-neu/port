import { describe, expect, it, vi } from 'vitest'
import { scopeTools } from '@/main/features/flow/scope/tools'
import type { AppContext } from '@/main/app/context'
import type { ReadyEntry } from '@/types/actions'
import type { FlowToolset } from '@/types/flow'
import type { TicketWriteResult } from '@/types/ticket-writes'
import type { FlowCard } from '@/utils/flow/cards'
import { parseScopeSummary, type TicketProposal } from '@/utils/scope/proposal'
import { parseStepResult } from '@/utils/scope/steps'
import { epicProposal, oneTicket } from '../../../../../fixtures/scope/proposal'

const ENTRY = { id: 'r1', path: '/work/repo', config: { repo: 'acme/app', ticketPrefix: '#', displayVocabulary: {} } } as unknown as ReadyEntry

interface Calls {
  readonly createTicket: ReturnType<typeof vi.fn>
  readonly linkParent: ReturnType<typeof vi.fn>
  readonly addBlockedBy: ReturnType<typeof vi.fn>
  readonly updateTicket: ReturnType<typeof vi.fn>
}

/** A tracker whose creates number 100, 101, … and whose other writes succeed, unless `results` overrides the nth create. */
function setup(createResults: readonly TicketWriteResult[] = []): { readonly toolset: FlowToolset; readonly calls: Calls; readonly run: (name: string, args: Record<string, unknown>) => Promise<{ text: string; isError: boolean }> } {
  let created = 0
  const ok = (number: number): TicketWriteResult => ({ ok: true, number, url: null })
  const calls: Calls = {
    createTicket: vi.fn(() => Promise.resolve(createResults[created] ?? ok(100 + created++))),
    linkParent: vi.fn(() => Promise.resolve(ok(0))),
    addBlockedBy: vi.fn(() => Promise.resolve(ok(0))),
    updateTicket: vi.fn(() => Promise.resolve(ok(12))),
  }
  const ctx = { tracker: calls, paths: { userData: '/data', temp: '/tmp' }, stores: { pipelineState: { ticket: () => null } } } as unknown as AppContext
  const toolset = scopeTools(ctx, ENTRY)
  const run = async (name: string, args: Record<string, unknown>) => {
    const tool = toolset.tools.find((candidate) => candidate.name === name)
    if (tool === undefined) throw new Error(`no tool ${name}`)
    const result = await tool.handler(args)
    return { text: result.content[0]?.text ?? '', isError: result.isError === true }
  }
  return { toolset, calls, run }
}

const reading = { idea: 'Pin sessions.', purpose: 'Find them fast.', affected: 'Everyone.', touches: ['Sidebar'], ambiguities: [] }
const minorBuild = { major: false, why: 'One line.' }

const approve = (toolset: FlowToolset, card: FlowCard, overruled = false): void => toolset.onApproved?.({ card, overruled })
const approveProposal = (toolset: FlowToolset, input: TicketProposal): void => {
  approve(toolset, { kind: 'reading', input: reading })
  approve(toolset, { kind: 'build', input: minorBuild })
  approve(toolset, { kind: 'proposal', input })
}

describe('scope tools', () => {
  it('walks reading, build and proposal in order and refuses writes until the proposal is approved', async () => {
    const { toolset, calls, run } = setup()
    const ready = (name: string): string | null => toolset.tools.find((tool) => tool.name === name)?.card?.ready?.() ?? null
    expect(ready('propose_build')).toContain('confirm_reading')
    approve(toolset, { kind: 'reading', input: reading })
    expect(ready('propose_build')).toBeNull()
    expect(ready('propose_tickets')).toContain('propose_build')
    approve(toolset, { kind: 'build', input: minorBuild })
    expect(ready('propose_tickets')).toBeNull()
    expect(parseStepResult((await run('propose_build', {})).text)).toMatchObject({ step: 'build', outcome: 'skipped', note: 'One line.' })
    expect((await run('create_ticket', { ref: 'T1' })).isError).toBe(true)
    approve(toolset, { kind: 'proposal', input: oneTicket() })
    expect((await run('create_ticket', { ref: 'T1' })).isError).toBe(false)
    expect(calls.createTicket).toHaveBeenCalledTimes(1)
  })

  it('writes an approved epic with its links and blockers, then reports it', async () => {
    const { toolset, calls, run } = setup()
    approveProposal(toolset, epicProposal())
    for (const ref of ['T1', 'T2', 'T3']) expect((await run('create_ticket', { ref })).isError).toBe(false)
    expect((await run('link_parent', { parent: 'T1', child: 'T2' })).isError).toBe(false)
    expect((await run('link_parent', { parent: 'T1', child: 'T3' })).isError).toBe(false)
    expect((await run('add_blocked_by', { blocked: 'T3', by: 'T2' })).isError).toBe(false)
    expect(calls.createTicket).toHaveBeenCalledTimes(3)
    expect(calls.createTicket.mock.calls[0]?.[0]).toMatchObject({ title: 'Title T1' })
    const summary = parseScopeSummary((await run('report_tickets', {})).text)
    expect(summary).toMatchObject({ repoId: 'r1', linked: 3, stopped: null, created: [{ key: '#100', epic: true }, { key: '#101' }, { key: '#102' }] })
  })

  it('writes nothing before the operator approves', async () => {
    const { calls, run } = setup()
    expect((await run('create_ticket', { ref: 'T1' })).isError).toBe(true)
    expect(calls.createTicket).not.toHaveBeenCalled()
    expect(parseScopeSummary((await run('report_tickets', {})).text)).toMatchObject({ created: [], stopped: null })
  })

  it('stops every later write after a create that may have landed', async () => {
    const { toolset, calls, run } = setup([{ ok: false, kind: 'may-exist', message: 'Created, but the key was unreadable.' }])
    approveProposal(toolset, epicProposal())
    await run('create_ticket', { ref: 'T1' })
    expect((await run('create_ticket', { ref: 'T1' })).isError).toBe(true)
    expect(calls.createTicket).toHaveBeenCalledTimes(1)
    expect(parseScopeSummary((await run('report_tickets', {})).text)?.stopped).not.toBeNull()
  })

  it('applies an approved update and refuses one that was not approved', async () => {
    const { toolset, calls, run } = setup()
    approveProposal(toolset, oneTicket({ existing: [{ key: '#12', action: 'update', why: 'Same request.', title: 'Better title' }] }))
    expect((await run('update_ticket', { key: '#99' })).isError).toBe(true)
    expect((await run('update_ticket', { key: '#12' })).isError).toBe(false)
    expect(calls.updateTicket).toHaveBeenCalledTimes(1)
    expect(calls.updateTicket.mock.calls[0]?.[0]).toMatchObject({ number: 12, title: 'Better title' })
  })
})
