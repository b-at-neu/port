import { describe, expect, it } from 'vitest'
import { trackerWriteTools } from '@/main/sessions/hosting/tracker-tools'
import type { TicketWriteResult, TicketWriteTarget } from '@/types/ticket-writes'
import type { RepoId } from '@/utils/repos'

const target: TicketWriteTarget = { repo: { owner: 'o', name: 'a' }, repoId: 'r' as RepoId, repoRoot: '/repo', auditDir: '/audit', scratchDir: '/tmp' }

function build(create: TicketWriteResult = { ok: true, number: 20, url: 'u' }) {
  const calls: string[] = []
  const ok = (name: string): Promise<TicketWriteResult> => {
    calls.push(name)
    return Promise.resolve({ ok: true, number: 1, url: null })
  }
  const tools = trackerWriteTools({
    target,
    ticketPrefix: '#',
    tracker: {
      createTicket: () => {
        calls.push('create')
        return Promise.resolve(create)
      },
      linkParent: (p) => ok(`link:${String(p.parent)}>${String(p.child)}`),
      addBlockedBy: (p) => ok(`block:${String(p.blocked)}<${String(p.by)}`),
      updateTicket: (p) => ok(`update:${String(p.number)}`),
    },
  })
  return { tools, calls }
}

const text = (result: { content: readonly { text: string }[] }) => JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>

describe('trackerWriteTools', () => {
  it('creates, links and blocks with the keys parsed to numbers', async () => {
    const { tools, calls } = build()
    expect(text(await tools.create({ title: 't', body: 'b' }))).toEqual({ ok: true, key: '#20', url: 'u' })
    await tools.link({ parent: '#20', child: '21' })
    await tools.block({ blocked: '#21', by: '#20' })
    expect(calls).toEqual(['create', 'link:20>21', 'block:21<20'])
  })

  it('reports may-exist as an error and makes exactly one call', async () => {
    const { tools, calls } = build({ ok: false, kind: 'may-exist', message: 'm' })
    const result = await tools.create({ title: 't', body: 'b' })
    expect(result).toMatchObject({ isError: true })
    expect(text(result)).toMatchObject({ ok: false, kind: 'may-exist' })
    expect(calls).toEqual(['create'])
  })

  it('rejects a malformed key and an empty update without calling the tracker', async () => {
    const { tools, calls } = build()
    expect(await tools.link({ parent: 'nope', child: '#2' })).toMatchObject({ isError: true })
    expect(await tools.update({ key: '#2' })).toMatchObject({ isError: true })
    expect(calls).toEqual([])
  })
})
