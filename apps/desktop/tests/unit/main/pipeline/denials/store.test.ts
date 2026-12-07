import { describe, expect, it } from 'vitest'
import { createDenialLedger, DENIAL_LEDGER_FILE } from '@/main/pipeline/denials/store'
import { createFakePlatform } from '../../../../support/fake-platform'
import type { FakePlatform } from '../../../../support/fake-platform'
import { REPO } from '../../../../support/tickets'

describe('denial ledger store', () => {
  it('persists a recorded denial for the next store over the same fs', async () => {
    const platform = createFakePlatform()
    const first = createDenialLedger(platform)
    await first.record(REPO, { rule: 'WebFetch', at: '2026-01-01T00:00:00.000Z', toolName: 'WebFetch', inputSummary: 'https://x', agent: 'plan', number: 3 })
    await first.record(REPO, { rule: 'WebFetch', at: '2026-01-01T00:01:00.000Z', toolName: 'WebFetch', inputSummary: 'https://y', agent: 'plan', number: 3 })

    const second = createDenialLedger(platform)
    await second.ready
    expect(second.read()).toMatchObject({ unreadable: null, repositories: [{ repoId: REPO, entries: [{ rule: 'WebFetch', count: 2, inputSummary: 'https://y' }] }] })
  })

  it('starts empty when the file is malformed and replaces it on the next record', async () => {
    const platform = createFakePlatform()
    await platform.fs.writeText(`${platform.paths.userData}/${DENIAL_LEDGER_FILE}`, '{ not json')
    const ledger = createDenialLedger(platform)
    await ledger.ready

    expect(ledger.read()).toEqual({ unreadable: 'reset', repositories: [] })
    await ledger.record(REPO, { rule: 'WebFetch', at: '2026-01-01T00:00:00.000Z', toolName: 'WebFetch', inputSummary: 'https://x', agent: 'plan', number: 3 })
    const stored = await platform.fs.readJson<{ version: number }>(`${platform.paths.userData}/${DENIAL_LEDGER_FILE}`)
    expect(stored.ok && stored.value.version).toBe(1)
  })

  it('never writes a file it could not read for an I/O reason', async () => {
    const platform = createFakePlatform()
    const failing: FakePlatform = { ...platform, fs: { ...platform.fs, readJson: (path) => (path.endsWith(DENIAL_LEDGER_FILE) ? Promise.resolve({ ok: false as const, kind: 'permission-denied' as const, message: 'EACCES' }) : platform.fs.readJson(path)) } }
    const ledger = createDenialLedger(failing)
    await ledger.record(REPO, { rule: 'WebFetch', at: '2026-01-01T00:00:00.000Z', toolName: 'WebFetch', inputSummary: 'https://x', agent: 'plan', number: 3 })

    expect(ledger.read().unreadable).toBe('EACCES')
    expect(await platform.fs.exists(`${platform.paths.userData}/${DENIAL_LEDGER_FILE}`)).toBe(false)
  })
})
