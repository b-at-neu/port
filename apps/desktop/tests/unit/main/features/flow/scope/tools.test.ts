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
function setup(createResults: readonly TicketWriteResult[] = [], extra: Record<string, unknown> = {}): { readonly toolset: FlowToolset; readonly calls: Calls; readonly run: (name: string, args: Record<string, unknown>) => Promise<{ text: string; isError: boolean }> } {
  let created = 0
  const ok = (number: number): TicketWriteResult => ({ ok: true, number, url: null })
  const calls: Calls = {
    createTicket: vi.fn(() => Promise.resolve(createResults[created] ?? ok(100 + created++))),
    linkParent: vi.fn(() => Promise.resolve(ok(0))),
    addBlockedBy: vi.fn(() => Promise.resolve(ok(0))),
    updateTicket: vi.fn(() => Promise.resolve(ok(12))),
  }
  const ctx = { tracker: calls, paths: { userData: '/data', temp: '/tmp' }, stores: { pipelineState: { ticket: () => null } }, artifactsScript: '/app/artifacts.mjs', ...extra } as unknown as AppContext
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

describe('scope tools mockups', () => {
  const fragments = { mockups: [{ label: 'Export button', html: '<button>Export</button>', refs: ['T1'] }, { label: 'Month picker', html: '<select></select>', refs: [] }] }
  const uiProposal = (): TicketProposal => oneTicket({ tickets: [{ ...oneTicket().tickets[0], ref: 'T1', ui: true, mockups: ['Export button'] } as TicketProposal['tickets'][number]] })
  const controls = (publish: unknown = { ok: true, stdout: '', stderr: '' }) => ({
    capture: { mockup: vi.fn((request: { theme: string; scrolls: boolean }) => Promise.resolve({ ok: true, dataUrl: `data:image/png;base64,${request.theme}` })) },
    run: vi.fn(() => Promise.resolve(publish)),
    fs: {
      writeJsonAtomic: vi.fn<(path: string, value: unknown) => Promise<{ ok: true; value: undefined }>>(() => Promise.resolve({ ok: true, value: undefined })),
      readJson: vi.fn(() =>
        Promise.resolve({
          ok: true,
          value: [
            { label: 'Export button', url: 'https://example.test/a.png' },
            { label: 'Export button (dark)', url: 'https://example.test/a-dark.png' },
          ],
        }),
      ),
    },
  })
  const prepare = (toolset: FlowToolset, input: unknown) => toolset.tools.find((tool) => tool.name === 'show_mockups')?.card?.prepare?.(input, new AbortController().signal)
  const settle = (toolset: FlowToolset): void => {
    approve(toolset, { kind: 'reading', input: reading })
    approve(toolset, { kind: 'build', input: minorBuild })
  }

  it('captures every fragment into a card and refuses the step before the build is settled', async () => {
    const extra = controls()
    const { toolset } = setup([], extra)
    expect(toolset.tools.find((tool) => tool.name === 'show_mockups')?.card?.ready?.(fragments)).toContain('confirm_reading')
    const result = await prepare(toolset, fragments)
    expect(result).toMatchObject({ ok: true, card: { kind: 'mockups', input: { mockups: [{ label: 'Export button', refs: ['T1'] }, { label: 'Month picker' }] } } })
    expect(extra.capture.mockup).toHaveBeenCalledTimes(4)
    expect(extra.capture.mockup.mock.calls.map(([request]) => [request.theme, request.scrolls])).toEqual([['light', false], ['dark', false], ['light', false], ['dark', false]])
  })

  it('passes scrolls through to every capture', async () => {
    const extra = controls()
    const { toolset } = setup([], extra)
    await prepare(toolset, { mockups: [{ ...fragments.mockups[0], scrolls: true }] })
    expect(extra.capture.mockup.mock.calls.map(([request]) => request.scrolls)).toEqual([true, true])
  })

  it('refuses a dark capture identical to the light one', async () => {
    const extra = controls()
    extra.capture.mockup = vi.fn(() => Promise.resolve({ ok: true, dataUrl: 'data:image/png;base64,AA==' }))
    const { toolset } = setup([], extra)
    expect(await prepare(toolset, fragments)).toMatchObject({ ok: false, message: expect.stringContaining('identical') as string })
  })

  it('publishes both captures of a mockup, light then dark, and folds them back', async () => {
    const extra = controls()
    const { toolset, calls, run } = setup([], extra)
    settle(toolset)
    const result = await prepare(toolset, fragments)
    if (result?.ok !== true) throw new Error('capture failed')
    approve(toolset, result.card)
    approve(toolset, { kind: 'proposal', input: uiProposal() })
    await run('create_ticket', { ref: 'T1' })
    expect(extra.fs.writeJsonAtomic.mock.calls[0]?.[1]).toMatchObject([{ label: 'Export button' }, { label: 'Export button (dark)' }])
    expect(calls.createTicket.mock.calls[0]?.[0]).toMatchObject({ body: expect.stringContaining('https://example.test/a-dark.png') as string })
  })

  it('names the fragment whose capture failed and returns no card', async () => {
    const extra = controls()
    extra.capture.mockup = vi.fn(() => Promise.resolve({ ok: false, message: 'did not load' } as never))
    const { toolset } = setup([], extra)
    expect(await prepare(toolset, fragments)).toMatchObject({ ok: false, message: expect.stringContaining('Export button') as string })
  })

  it('publishes approved mockups once and puts them in the ticket body', async () => {
    const extra = controls()
    const { toolset, calls, run } = setup([], extra)
    settle(toolset)
    const result = await prepare(toolset, fragments)
    if (result?.ok !== true) throw new Error('capture failed')
    approve(toolset, result.card)
    approve(toolset, { kind: 'proposal', input: uiProposal() })
    expect((await run('create_ticket', { ref: 'T1' })).isError).toBe(false)
    expect(extra.run).toHaveBeenCalledTimes(1)
    expect(calls.createTicket.mock.calls[0]?.[0]).toMatchObject({ body: expect.stringContaining('https://example.test/a.png') as string })
  })

  it('stops every write when publishing fails', async () => {
    const extra = controls({ ok: false, kind: 'nonzero', code: 1, stdout: '', stderr: 'no push access' })
    const { toolset, calls, run } = setup([], extra)
    settle(toolset)
    const result = await prepare(toolset, fragments)
    if (result?.ok !== true) throw new Error('capture failed')
    approve(toolset, result.card)
    approve(toolset, { kind: 'proposal', input: uiProposal() })
    expect((await run('create_ticket', { ref: 'T1' })).isError).toBe(true)
    expect(calls.createTicket).not.toHaveBeenCalled()
    expect(parseScopeSummary((await run('report_tickets', {})).text)?.stopped?.reason).toContain('no push access')
  })

  it('never publishes for a proposal that names no mockup', async () => {
    const extra = controls()
    const { toolset, run } = setup([], extra)
    approveProposal(toolset, oneTicket())
    await run('create_ticket', { ref: 'T1' })
    expect(extra.run).not.toHaveBeenCalled()
  })

  it('refuses a proposal naming a mockup the operator never approved', () => {
    const { toolset } = setup()
    settle(toolset)
    expect(toolset.tools.find((tool) => tool.name === 'propose_tickets')?.card?.ready?.(uiProposal())).toContain('Export button')
  })
})

describe('scope tools', () => {
  it('walks reading, build and proposal in order and refuses writes until the proposal is approved', async () => {
    const { toolset, calls, run } = setup()
    const ready = (name: string): string | null => toolset.tools.find((tool) => tool.name === name)?.card?.ready?.(oneTicket()) ?? null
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

describe('scope tools finished', () => {
  it('is false before report_tickets', async () => {
    const { toolset, run } = setup()
    approveProposal(toolset, oneTicket())
    await run('create_ticket', { ref: 'T1' })
    expect(toolset.finished?.()).toBe(false)
  })

  it('is false after report_tickets with nothing created', async () => {
    const { toolset, run } = setup()
    await run('report_tickets', {})
    expect(toolset.finished?.()).toBe(false)
  })

  it('is false after a stop before any create', async () => {
    const { toolset, run } = setup([{ ok: false, kind: 'may-exist', message: 'Created, but the key was unreadable.' }])
    approveProposal(toolset, epicProposal())
    await run('create_ticket', { ref: 'T2' })
    await run('report_tickets', {})
    expect(toolset.finished?.()).toBe(false)
  })

  it('is false after an update-only proposal', async () => {
    const { toolset, run } = setup()
    approveProposal(toolset, oneTicket({ existing: [{ key: '#12', action: 'update', why: 'Same request.', title: 'Better title' }] }))
    await run('update_ticket', { key: '#12' })
    await run('report_tickets', {})
    expect(toolset.finished?.()).toBe(false)
  })

  it('is true after report_tickets following one successful create', async () => {
    const { toolset, run } = setup()
    approveProposal(toolset, oneTicket())
    await run('create_ticket', { ref: 'T1' })
    await run('report_tickets', {})
    expect(toolset.finished?.()).toBe(true)
  })
})
