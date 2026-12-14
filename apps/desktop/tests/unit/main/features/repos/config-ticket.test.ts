import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { configTicket } from '@/main/features/repos/config-ticket'
import { appendAudit } from '@/main/github/writes/audit'
import type { TicketWriteResult } from '@/types/ticket-writes'
import { isUpgradeAuditEntry, type UpgradeAuditEntry } from '@/types/writes'
import type { RepoId } from '@/utils/repos'

const repoId = 'r' as RepoId

const entry = (fields: Partial<UpgradeAuditEntry>): UpgradeAuditEntry => ({
  at: '2026-01-01T00:00:00.000Z',
  repo: 'o/n',
  repoId,
  action: 'repo-upgrade',
  from: '1.0.0',
  to: '1.1.0',
  ticket: 5,
  number: null,
  call: null,
  result: 'failed',
  failure: 'boom',
  ...fields,
})

async function run(options: { entries?: readonly (UpgradeAuditEntry | Record<string, unknown>)[]; created?: TicketWriteResult; unreadable?: boolean; to?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'config-ticket-'))
  if (options.unreadable === true) mkdirSync(join(dir, 'writes.jsonl'))
  for (const line of options.entries ?? []) await appendAudit(dir, line as UpgradeAuditEntry)
  let creates = 0
  const tracker = {
    createTicket: () => {
      creates += 1
      return Promise.resolve(options.created ?? { ok: true as const, number: 12, url: null })
    },
  }
  const to = options.to ?? '1.1.0'
  const result = await configTicket(
    { tracker, paths: { userData: dir, temp: dir, logs: dir } } as never,
    {
      target: { repo: { owner: 'o', name: 'n' }, repoId, repoRoot: '/repo', auditDir: dir, scratchDir: dir },
      prefix: '#',
      title: 'Upgrade',
      body: 'b',
      previous: isUpgradeAuditEntry,
      match: (earlier) => earlier.to === to && earlier.repoId === repoId,
    },
  )
  return { result, creates }
}

describe('configTicket', () => {
  it('creates a ticket when nothing earlier exists', async () => {
    expect(await run()).toEqual({ result: { ok: true, number: 12, key: '#12', reused: false }, creates: 1 })
  })

  it('reuses the ticket of the newest attempt when it failed', async () => {
    expect(await run({ entries: [entry({ ticket: 4, result: 'applied' }), entry({ ticket: 5 })] })).toEqual({ result: { ok: true, number: 5, key: '#5', reused: true }, creates: 0 })
  })

  it('creates a new ticket when the newest attempt opened its pull request', async () => {
    expect(await run({ entries: [entry({ ticket: 5 }), entry({ ticket: 6, result: 'applied' })] })).toMatchObject({ result: { ok: true, number: 12, reused: false }, creates: 1 })
  })

  it('ignores an attempt at another version', async () => {
    expect(await run({ entries: [entry({ to: '1.0.5' })] })).toMatchObject({ result: { ok: true, number: 12 }, creates: 1 })
  })

  it('ignores a legacy entry without a ticket', async () => {
    const legacy: Record<string, unknown> = { ...entry({}) }
    delete legacy.ticket
    expect(await run({ entries: [legacy] })).toMatchObject({ result: { ok: true, number: 12 }, creates: 1 })
  })

  it('fails closed when the write log cannot be read', async () => {
    const { result, creates } = await run({ unreadable: true })
    expect(result).toMatchObject({ ok: false })
    expect(result.ok === false && result.message).toContain("Couldn't read port's write log")
    expect(creates).toBe(0)
  })

  it('stops when the tracker cannot say whether the ticket exists', async () => {
    const { result } = await run({ created: { ok: false, kind: 'may-exist', message: 'lost' } })
    expect(result.ok === false && result.message).toContain('check the tracker before filing it again')
  })
})
