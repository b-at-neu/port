import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createIssue, updateIssue } from '@/main/github/writes/tickets'
import type { GitHubWriteContext } from '@/main/github/context'
import type { GitHubRepoRef } from '@/types/github'
import type { RepoId } from '@/utils/repos'
import { createFakePlatform } from '../../../../support/fake-platform'

function setup(ghWrite: GitHubWriteContext['ghWrite'], operatorLogin: GitHubWriteContext['operatorLogin'] = () => Promise.resolve({ ok: true as const, login: 'octocat' })) {
  const dir = mkdtempSync(join(tmpdir(), 'port-tickets-'))
  const platform = createFakePlatform()
  const argvs: (readonly string[])[] = []
  const ctx = {
    ...platform,
    git: () => Promise.resolve({ ok: true as const, stdout: '.git\n', stderr: '' }),
    ghWrite: (_repo: GitHubRepoRef, argv: readonly string[]) => {
      argvs.push(argv)
      return ghWrite(_repo, argv)
    },
    operatorLogin,
  } as unknown as GitHubWriteContext
  const target = { repo: { owner: 'o', name: 'a' }, repoId: 'r' as RepoId, repoRoot: dir, auditDir: dir, scratchDir: dir }
  const audit = () => readFileSync(join(dir, 'writes.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
  return { ctx, target, argvs, audit }
}

const stdout = (text: string) => () => Promise.resolve({ ok: true as const, stdout: text, stderr: '' })

describe('createIssue', () => {
  it('reads the number from the URL on the last line and audits once', async () => {
    const { ctx, target, argvs, audit } = setup(stdout('Creating issue\nhttps://github.com/o/a/issues/12\n'))
    expect(await createIssue(ctx, { target, title: 't', body: 'body' })).toEqual({ ok: true, number: 12, url: 'https://github.com/o/a/issues/12' })
    expect(argvs[0]?.slice(0, 6)).toEqual(['issue', 'create', '--repo', 'o/a', '--title', 't'])
    expect(argvs[0]).not.toContain('body')
    expect(audit()).toMatchObject([{ action: 'ticket-create', number: 12, key: '#12', result: 'applied', bodyBytes: 4 }])
  })

  it('assigns the ticket to the acting account only when asked', async () => {
    const { ctx, target, argvs } = setup(() => Promise.resolve({ ok: true as const, stdout: 'https://github.com/o/a/issues/12\n', stderr: '' }))
    await createIssue(ctx, { target, title: 't', body: 'b', assignSelf: true })
    await createIssue(ctx, { target, title: 't', body: 'b' })
    const creates = argvs.filter((argv) => argv[0] === 'issue')
    expect(creates[0]?.slice(-2)).toEqual(['--assignee', 'octocat'])
    expect(creates[1]).not.toContain('--assignee')
  })

  it('fails without creating when the acting login cannot be resolved', async () => {
    const { ctx, target, argvs } = setup(stdout(''), () => Promise.resolve({ ok: false as const, kind: 'no-data', message: 'err' }))
    expect(await createIssue(ctx, { target, title: 't', body: 'b', assignSelf: true })).toMatchObject({ ok: false, kind: 'failed' })
    expect(argvs.some((argv) => argv[0] === 'issue')).toBe(false)
  })

  it('says may-exist when gh exits 0 without a URL', async () => {
    const { ctx, target, audit } = setup(stdout(''))
    expect(await createIssue(ctx, { target, title: 't', body: 'b' })).toMatchObject({ ok: false, kind: 'may-exist' })
    expect(audit()).toMatchObject([{ result: 'uncertain' }])
  })

  it('reports a failed gh call as failed', async () => {
    const { ctx, target, audit } = setup(() => Promise.resolve({ ok: false as const, kind: 'forbidden', exitCode: 1, stdout: '', stderr: 'no' } as never))
    expect(await createIssue(ctx, { target, title: 't', body: 'b' })).toMatchObject({ ok: false, kind: 'failed' })
    expect(audit()).toMatchObject([{ result: 'failed' }])
  })
})

describe('updateIssue', () => {
  it('refuses a pull request without calling gh', async () => {
    const { ctx, target, argvs } = setup(stdout(''))
    const result = await updateIssue(ctx, () => Promise.resolve({ ok: true, kind: 'pull-request' }), { target, number: 5, title: 'x', body: null })
    expect(result).toMatchObject({ ok: false, kind: 'invalid' })
    expect(argvs).toEqual([])
  })

  it('reports a missing issue as not-found', async () => {
    const { ctx, target } = setup(stdout(''))
    expect(await updateIssue(ctx, () => Promise.resolve({ ok: true, kind: null }), { target, number: 5, title: 'x', body: null })).toEqual({ ok: false, kind: 'not-found', number: 5 })
  })

  it('edits the title and body through a file', async () => {
    const { ctx, target, argvs, audit } = setup(stdout(''))
    expect(await updateIssue(ctx, () => Promise.resolve({ ok: true, kind: 'issue' }), { target, number: 5, title: 'x', body: 'new' })).toMatchObject({ ok: true, number: 5 })
    expect(argvs[0]?.slice(0, 6)).toEqual(['issue', 'edit', '5', '--repo', 'o/a', '--title'])
    expect(argvs[0]).toContain('--body-file')
    expect(audit()).toMatchObject([{ action: 'ticket-update', titleChanged: true, bodyBytes: 3, result: 'applied' }])
  })
})
