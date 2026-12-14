import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createRoutedTracker } from '@/main/app/tracker'
import type { LinearTracker } from '@/main/linear/tracker'
import type { Repos } from '@/main/repos'
import type { ItemsByNumberFetch } from '@/types/github'
import type { Tracker } from '@/types/tracker'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import type { RepoId } from '@/utils/repos'
import { createFakePlatform } from '../../../support/fake-platform'
import { repoConfig } from '../../../support/repo-config'

const fetchedAt = '2026-01-01T00:00:00.000Z'
const resolved = (kind: 'issue' | 'pull-request', number: number): ItemsByNumberFetch => ({
  ok: true,
  resolved: [{ number, kind, state: 'OPEN', mergedAt: null, closedAt: null, title: 't', url: 'u', labels: [], assignees: [], headRefName: null, author: null }],
  unavailable: [],
  fetchedAt,
})

function reposWith(tracker: 'linear' | 'github' | null): Repos {
  const repositories = tracker === null ? [] : [{ id: 'r' as RepoId, path: '/repo', displayName: 'o/a', status: 'ready' as const, config: repoConfig({ tracker }), diagnostics: [] }]
  return { list: () => Promise.resolve({ ok: true, repositories }) } as unknown as Repos
}

function setup(tracker: 'linear' | 'github' | null) {
  const calls: string[] = []
  const github = {
    readItemsByNumber: (params) => {
      calls.push(`github:${params.refs.map((ref) => ref.kind).join(',')}`)
      return Promise.resolve(resolved('pull-request', 9))
    },
    postComment: () => {
      calls.push('github:postComment')
      return Promise.resolve({ kind: 'no-op' as const })
    },
    mirrorIssue: () => {
      calls.push('github:mirrorIssue')
      return Promise.resolve({ kind: 'no-op' as const })
    },
    createTicket: () => {
      calls.push('github:createTicket')
      return Promise.resolve({ ok: true as const, number: 1, url: null })
    },
  } as Partial<Tracker> as Tracker
  const linear = {
    readItemsByNumber: (_subject, params) => {
      calls.push(`linear:${params.refs.map((ref) => ref.kind).join(',')}`)
      return Promise.resolve(resolved('issue', 7))
    },
    postComment: () => {
      calls.push('linear:postComment')
      return Promise.resolve({ kind: 'applied' as const, argv: ['linear', 'commentCreate', 'ENG-7'] })
    },
    mirrorIssue: () => {
      calls.push('linear:mirrorIssue')
      return Promise.resolve({ kind: 'no-op' as const })
    },
    createTicket: () => {
      calls.push('linear:createTicket')
      return Promise.resolve({ result: { ok: true as const, number: 4, url: null }, call: ['linear', 'issueCreate', 'GAD-4'] })
    },
  } as Partial<LinearTracker> as LinearTracker
  const platform = { ...createFakePlatform(), git: () => Promise.resolve({ ok: true as const, stdout: '.git\n', stderr: '' }) }
  const router = createRoutedTracker(platform, { github, linear, repos: reposWith(tracker), records: () => 'untracked' })
  return { router, calls }
}

const repo = { owner: 'o', name: 'a' }
const comment = (kind: 'issue' | 'pull-request', auditDir: string) => ({ request: { repoId: 'r' as RepoId, repo: 'o/a', kind, number: 7, body: 'hello', action: 'test', scratchDir: auditDir }, repoRoot: '/repo', auditDir })

describe('createRoutedTracker', () => {
  it('sends everything to GitHub for a GitHub repository', async () => {
    const { router, calls } = setup('github')
    await router.readItemsByNumber({ repo, refs: [{ kind: 'issue', number: 7 }] })
    expect(calls).toEqual(['github:issue'])
  })

  it('falls back to GitHub for a repository it does not know', async () => {
    const { router, calls } = setup(null)
    await router.readItemsByNumber({ repo, refs: [{ kind: 'issue', number: 7 }] })
    expect(calls).toEqual(['github:issue'])
  })

  it('splits a mixed read by kind and merges both sides', async () => {
    const { router, calls } = setup('linear')
    const read = await router.readItemsByNumber({ repo, refs: [{ kind: 'issue', number: 7 }, { kind: 'pull-request', number: 9 }] })
    expect(calls.sort()).toEqual(['github:pull-request', 'linear:issue'])
    expect(read.ok && read.resolved.map((item) => item.number)).toEqual([7, 9])
  })

  it('does not call GitHub for an issue-only read', async () => {
    const { router, calls } = setup('linear')
    await router.readItemsByNumber({ repo, refs: [{ kind: 'issue', number: 7 }] })
    expect(calls).toEqual(['linear:issue'])
  })

  it('fails the whole read when one side fails', async () => {
    const failing = createRoutedTracker(createFakePlatform(), {
      github: { readItemsByNumber: () => Promise.resolve({ ok: false, kind: 'network', message: 'down', fetchedAt }) } as Partial<Tracker> as Tracker,
      linear: { readItemsByNumber: () => Promise.resolve(resolved('issue', 7)) } as Partial<LinearTracker> as LinearTracker,
      repos: reposWith('linear'),
      records: () => 'untracked',
    })
    expect(await failing.readItemsByNumber({ repo, refs: [{ kind: 'issue', number: 7 }, { kind: 'pull-request', number: 9 }] })).toMatchObject({ ok: false, kind: 'network' })
  })

  it('runs a Linear write and leaves one audit entry', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'port-router-'))
    const { router, calls } = setup('linear')
    expect(await router.postComment(comment('issue', dir))).toEqual({ kind: 'applied', argv: ['linear', 'commentCreate', 'ENG-7'] })
    expect(calls).toEqual(['linear:postComment'])
    const lines = readFileSync(join(dir, 'writes.jsonl'), 'utf8').trim().split('\n')
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ repo: 'o/a', kind: 'issue', number: 7, call: ['linear', 'commentCreate', 'ENG-7'], commentBytes: 5 })
  })

  it('files a ticket on the Linear team an override names, for a repository that is not registered', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'port-router-'))
    const { router, calls } = setup(null)
    const linear = { tracker: 'linear' as const, ticketPrefix: 'GAD', displayVocabulary: resolveDisplayVocabulary({}) }
    const target = { repo, repoId: 'r' as RepoId, repoRoot: '/repo', auditDir: dir, scratchDir: dir }
    expect(await router.createTicket({ target, title: 'Adopt port', body: 'b', linear })).toEqual({ ok: true, number: 4, url: null })
    expect(calls).toEqual(['linear:createTicket'])
    expect(JSON.parse(readFileSync(join(dir, 'writes.jsonl'), 'utf8').trim())).toMatchObject({ action: 'ticket-create', key: 'GAD-4' })
  })

  it('sends a pull-request comment to GitHub even on a Linear repository', async () => {
    const { router, calls } = setup('linear')
    await router.postComment(comment('pull-request', tmpdir()))
    expect(calls).toEqual(['github:postComment'])
  })
})

describe('createRoutedTracker updateTicket guard', () => {
  const target = (auditDir: string) => ({ repo, repoId: 'r' as RepoId, repoRoot: '/repo', auditDir, scratchDir: auditDir })
  const preflight = (item: { labels: string[] } | null | 'fail') => () =>
    Promise.resolve(item === 'fail' ? { ok: false, kind: 'network', message: 'down' } : { ok: true, item: item === null ? null : { number: 7, kind: 'issue', state: 'OPEN', labels: item.labels } })

  function build(read: ReturnType<typeof preflight>, state: 'tracked' | 'untracked' | 'unknown') {
    const calls: string[] = []
    const github = {
      readClaimPreflight: read,
      updateTicket: () => {
        calls.push('github:updateTicket')
        return Promise.resolve({ ok: true as const, number: 7, url: null })
      },
    } as unknown as Tracker
    const platform = { ...createFakePlatform(), git: () => Promise.resolve({ ok: true as const, stdout: '.git\n', stderr: '' }) }
    const router = createRoutedTracker(platform, { github, linear: {} as LinearTracker, repos: reposWith('github'), records: () => state })
    return { router, calls }
  }
  const audit = (dir: string) => readFileSync(join(dir, 'writes.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)

  it('refuses a ticket with a pipeline record, makes no vendor call, and audits the refusal', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'port-guard-'))
    const { router, calls } = build(preflight({ labels: [] }), 'tracked')
    expect(await router.updateTicket({ target: target(dir), number: 7, title: 'x', body: null })).toMatchObject({ ok: false, kind: 'taken-up', reason: { kind: 'pipeline-record' } })
    expect(calls).toEqual([])
    expect(audit(dir)).toMatchObject([{ action: 'ticket-update', result: 'refused', refusal: { kind: 'pipeline-record' } }])
  })

  it('fails closed when the ticket cannot be read', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'port-guard-'))
    const { router, calls } = build(preflight('fail'), 'untracked')
    expect(await router.updateTicket({ target: target(dir), number: 7, title: 'x', body: null })).toMatchObject({ kind: 'taken-up', reason: { kind: 'unverifiable' } })
    expect(calls).toEqual([])
  })

  it('fails closed before the pipeline store is seeded', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'port-guard-'))
    const { router } = build(preflight({ labels: [] }), 'unknown')
    expect(await router.updateTicket({ target: target(dir), number: 7, title: 'x', body: null })).toMatchObject({ kind: 'taken-up', reason: { kind: 'unverifiable' } })
  })

  it('reaches the vendor for a free ticket', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'port-guard-'))
    const { router, calls } = build(preflight({ labels: [] }), 'untracked')
    expect(await router.updateTicket({ target: target(dir), number: 7, title: 'x', body: null })).toMatchObject({ ok: true })
    expect(calls).toEqual(['github:updateTicket'])
  })
})

describe('createRoutedTracker board, backlog and ledger calls', () => {
  const answer = () => Promise.resolve({ ok: false } as never)
  function vendor(name: string, calls: string[]) {
    const call = (member: string) => () => {
      calls.push(`${name}:${member}`)
      return answer()
    }
    return {
      readBoardIssues: call('readBoardIssues'),
      listBacklog: call('listBacklog'),
      readTicket: call('readTicket'),
      readLedger: call('readLedger'),
      writeLedger: call('writeLedger'),
      precheck: call('precheck'),
      forget: () => void calls.push(`${name}:forget`),
    }
  }
  function build(tracker: 'linear' | 'github') {
    const calls: string[] = []
    const router = createRoutedTracker(createFakePlatform(), { github: vendor('github', calls) as unknown as Tracker, linear: vendor('linear', calls) as unknown as LinearTracker, repos: reposWith(tracker), records: () => 'untracked' })
    return { router, calls }
  }
  const repo = { owner: 'o', name: 'a' }
  const members = [
    ['readBoardIssues', (router: Tracker) => router.readBoardIssues({ repo, vocabulary: {} as never, tracked: null })],
    ['listBacklog', (router: Tracker) => router.listBacklog({ repo, tracked: new Set() })],
    ['readTicket', (router: Tracker) => router.readTicket({ repo, number: 7 })],
    ['readLedger', (router: Tracker) => router.readLedger({ owner: 'o', name: 'a', issue: 7 })],
    ['writeLedger', (router: Tracker) => router.writeLedger({ owner: 'o', name: 'a', issue: 7, ref: null, body: 'b', scratchDir: '/tmp' })],
    ['precheck', (router: Tracker) => router.precheck({ repoId: 'r' as RepoId, repo })],
  ] as const

  it.each(members)('sends %s to Linear on a Linear repository', async (member, run) => {
    const { router, calls } = build('linear')
    await run(router)
    expect(calls).toEqual([`linear:${member}`])
  })

  it.each(members)('sends %s to GitHub on a GitHub repository', async (member, run) => {
    const { router, calls } = build('github')
    await run(router)
    expect(calls).toEqual([`github:${member}`])
  })

  it('forgets a repository on both vendors', () => {
    const { router, calls } = build('linear')
    router.forget('r' as RepoId)
    expect(calls).toEqual(['github:forget', 'linear:forget'])
  })
})
