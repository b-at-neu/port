import { describe, expect, it } from 'vitest'
import { fileFindings } from '@/main/features/analyze/findings'
import type { Platform } from '@/main/platform'
import type { WrapUpInput } from '@/types/analyze'
import type { TicketWriteResult } from '@/types/ticket-writes'
import { createTestContext } from '../../../../support/context'
import { readyEntry } from '../../../../support/repo-config'

const finding = (id: string) => ({ id, title: `Title ${id}`, rule: 'Rule', paths: ['src/a.ts'], body: `Body ${id}` })
const INPUT: WrapUpInput = { summary: 's', pr: { number: 3, url: 'https://github.com/o/a/pull/3' }, findings: [finding('a'), finding('b'), finding('c')] }

function scenario(results: readonly TicketWriteResult[]) {
  const created: { readonly title: string; readonly body: string }[] = []
  const queue = [...results]
  const git: Platform['git'] = (args) => (args[0] === 'branch' ? Promise.resolve({ ok: true as const, stdout: 'port/analyze-1\n', stderr: '' }) : Promise.reject(new Error('unscripted git')))
  const githubHttp: Platform['githubHttp'] = (request) =>
    request.path.includes('/commits/')
      ? Promise.resolve({ ok: true, status: 200, headers: {}, body: JSON.stringify({ sha: 'oid', commit: { tree: { sha: 'tree' } } }) })
      : Promise.resolve({ ok: true, status: 200, headers: {}, body: JSON.stringify([{ number: 3, html_url: 'https://github.com/o/a/pull/3' }]) })
  const ctx = createTestContext({ repositories: [readyEntry()], platform: { git, githubHttp } })
  const tracker = {
    ...ctx.tracker,
    createTicket: (params: { readonly title: string; readonly body: string }): Promise<TicketWriteResult> => {
      created.push({ title: params.title, body: params.body })
      return Promise.resolve(queue.shift() ?? { ok: false, kind: 'invalid', message: 'out of results' })
    },
  }
  return { ctx: { ...ctx, tracker }, run: { entry: readyEntry(), cwd: '/work' }, created }
}

const ok = (number: number): TicketWriteResult => ({ ok: true, number, url: `https://github.com/o/a/issues/${String(number)}` })

describe('fileFindings', () => {
  it('files only the picked findings, in the agent order, each pointing at the pull request', async () => {
    const s = scenario([ok(10), ok(11)])
    const result = await fileFindings(s.ctx, s.run, INPUT, ['c', 'a'])
    expect(s.created.map((item) => item.title)).toEqual(['Title a', 'Title c'])
    expect(s.created[0]?.body).toContain('pull/3')
    expect(result).toContain('issues/10')
  })

  it('files nothing when nothing was picked', async () => {
    const s = scenario([])
    expect(await fileFindings(s.ctx, s.run, INPUT, [])).toContain('Nothing was picked')
    expect(s.created).toEqual([])
  })

  it.each<[string, TicketWriteResult]>([
    ['a refusal', { ok: false, kind: 'invalid', message: 'bad title' }],
    ['an uncertain create', { ok: false, kind: 'may-exist', message: 'key unreadable' }],
  ])('stops at %s and never retries or continues', async (_name, failure) => {
    const s = scenario([ok(10), failure, ok(12)])
    const result = await fileFindings(s.ctx, s.run, INPUT, ['a', 'b', 'c'])
    expect(s.created).toHaveLength(2)
    expect(result).toContain('Stopped at "Title b"')
    expect(result).toContain('1 more')
  })
})
