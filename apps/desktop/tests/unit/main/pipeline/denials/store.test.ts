import { describe, expect, it } from 'vitest'
import { createDenialLedger, DENIAL_LEDGER_FILE } from '@/main/pipeline/denials/store'
import { createPipelineStateStore } from '@/main/pipeline/state/store'
import { createFakePlatform } from '../../../../support/fake-platform'
import type { FakePlatform } from '../../../../support/fake-platform'
import { REPO, runOf, ticketOf } from '../../../../support/tickets'

const denial = (id: string, at: string) => ({ id, toolName: 'Bash', inputSummary: 'curl x', rule: 'Bash(curl *)', at })

function platformWithRunDenials(count: number): FakePlatform {
  const platform = createFakePlatform()
  const denials = Array.from({ length: count }, (_, index) => denial(`d${String(index)}`, `2026-01-01T00:0${String(index)}:00.000Z`))
  const ticket = ticketOf({ runs: [runOf({ denials })] })
  void platform.fs.writeJsonAtomic(`${platform.paths.userData}/pipeline-state.json`, { version: 3, dispatch: {}, repositories: { [REPO]: { seededAt: '2026-01-01T00:00:00.000Z', tickets: { '843': ticket } } } })
  return platform
}

function ledgerOver(platform: FakePlatform) {
  return createDenialLedger(platform, createPipelineStateStore(platform))
}

describe('denial ledger store', () => {
  it('seeds a missing file from the run denials and writes it', async () => {
    const platform = platformWithRunDenials(2)
    const ledger = ledgerOver(platform)
    await ledger.ready

    expect(ledger.read().repositories[0]?.entries[0]).toMatchObject({ count: 2 })
    const stored = await platform.fs.readJson<{ seededAt: string | null }>(`${platform.paths.userData}/${DENIAL_LEDGER_FILE}`)
    expect(stored.ok && stored.value.seededAt).not.toBeNull()
  })

  it('reads a written ledger back without seeding it again', async () => {
    const platform = platformWithRunDenials(1)
    await ledgerOver(platform).ready
    const state = createPipelineStateStore(platform)
    await state.ready
    await state.startRun(REPO, runOf({ id: 'run-late', denials: [denial('late', '2026-01-02T00:00:00.000Z')] }))

    const reloaded = ledgerOver(platform)
    await reloaded.ready
    expect(reloaded.read().repositories[0]?.entries[0]?.count).toBe(1)
  })

  it('persists a recorded denial for the next store over the same fs', async () => {
    const platform = createFakePlatform()
    const first = ledgerOver(platform)
    await first.record(REPO, { rule: 'WebFetch', at: '2026-01-01T00:00:00.000Z', toolName: 'WebFetch', inputSummary: 'https://x', agent: 'plan', number: 3 })
    await first.record(REPO, { rule: 'WebFetch', at: '2026-01-01T00:01:00.000Z', toolName: 'WebFetch', inputSummary: 'https://y', agent: 'plan', number: 3 })

    const second = ledgerOver(platform)
    await second.ready
    expect(second.read()).toMatchObject({ unreadable: null, repositories: [{ repoId: REPO, entries: [{ rule: 'WebFetch', count: 2, inputSummary: 'https://y' }] }] })
  })

  it('recounts from the runs when the file is malformed and replaces it', async () => {
    const platform = platformWithRunDenials(1)
    await platform.fs.writeText(`${platform.paths.userData}/${DENIAL_LEDGER_FILE}`, '{ not json')
    const ledger = ledgerOver(platform)
    await ledger.ready

    expect(ledger.read().unreadable).toBe('reset')
    expect(ledger.read().repositories[0]?.entries[0]?.count).toBe(1)
    const stored = await platform.fs.readJson<{ version: number }>(`${platform.paths.userData}/${DENIAL_LEDGER_FILE}`)
    expect(stored.ok && stored.value.version).toBe(1)
  })

  it('never writes a file it could not read for an I/O reason', async () => {
    const platform = createFakePlatform()
    const failing: FakePlatform = { ...platform, fs: { ...platform.fs, readJson: (path) => (path.endsWith(DENIAL_LEDGER_FILE) ? Promise.resolve({ ok: false as const, kind: 'permission-denied' as const, message: 'EACCES' }) : platform.fs.readJson(path)) } }
    const ledger = ledgerOver(failing)
    await ledger.record(REPO, { rule: 'WebFetch', at: '2026-01-01T00:00:00.000Z', toolName: 'WebFetch', inputSummary: 'https://x', agent: 'plan', number: 3 })

    expect(ledger.read().unreadable).toBe('EACCES')
    expect(await platform.fs.exists(`${platform.paths.userData}/${DENIAL_LEDGER_FILE}`)).toBe(false)
  })
})
