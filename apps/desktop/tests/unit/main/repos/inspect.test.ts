import { describe, expect, it } from 'vitest'
import type { Platform } from '@/main/platform'
import type { CommandResult } from '@/types/platform'
import { inspectRepository as inspect, isDisqualifying } from '@/main/repos/inspect'
import { MIGRATIONS } from '@/main/repos/config/migrations'
import { codeConfigVersion } from '@/main/repos/config/version'
import legacy from '../../../fixtures/port-config/0.0.json'
import current from '../../../fixtures/port-config/2.0.json'
import pkg from '../../../../package.json'

const ROOT = '/work/demo'
const APP = codeConfigVersion(pkg.version, MIGRATIONS)

type InspectCtx = Pick<Platform, 'git' | 'fs' | 'claudeConfigFile'>
type ReadJson = Platform['fs']['readJson']

const inspectRepository = (ctx: InspectCtx, path: string) => inspect(ctx, path, APP)

const NOT_FOUND: ReadJson = () => Promise.resolve({ ok: false, kind: 'not-found', message: 'missing' })

function ctxWith(config: unknown, readJson: ReadJson = NOT_FOUND): InspectCtx {
  const git = (args: readonly string[]): Promise<CommandResult> => {
    if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') {
      return Promise.resolve({ ok: true, stdout: `${ROOT}\n`, stderr: '' })
    }
    if (args[0] === 'rev-parse') return Promise.resolve({ ok: true, stdout: 'abc\n', stderr: '' })
    if (args[0] === 'show' && args[1] === 'refs/remotes/origin/HEAD:.claude/port.config.json') {
      return Promise.resolve({ ok: true, stdout: JSON.stringify(config), stderr: '' })
    }
    return Promise.resolve({ ok: false, kind: 'nonzero', code: 128, stdout: '', stderr: 'path does not exist' })
  }
  const fs = { stat: () => Promise.resolve({ ok: true, value: { kind: 'directory' } }), readJson }
  return { git, fs, claudeConfigFile: '/test/.claude.json' } as unknown as InspectCtx
}

describe('inspectRepository — folder-untrusted', () => {
  const globalConfig = (projects: unknown): ReadJson => () => Promise.resolve({ ok: true, value: { projects } } as never)
  const hasUntrusted = (entry: Awaited<ReturnType<typeof inspectRepository>>) => entry.diagnostics.some((d) => d.kind === 'folder-untrusted')

  it('flags a repository the global config does not trust', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n' }, globalConfig({ '/elsewhere': { hasTrustDialogAccepted: true } })), ROOT)
    expect(hasUntrusted(entry)).toBe(true)
  })

  it('is quiet when the repository is trusted', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n' }, globalConfig({ [ROOT]: { hasTrustDialogAccepted: true } })), ROOT)
    expect(hasUntrusted(entry)).toBe(false)
  })

  it('is quiet when the global config cannot be read', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n' }), ROOT)
    expect(hasUntrusted(entry)).toBe(false)
  })
})

describe('isDisqualifying', () => {
  it.each([
    [{ path: '/tracker', message: 'must be one of: github, linear' }, true],
    [{ path: '/ticketPrefix', message: 'bad' }, true],
    [{ path: '/repo', message: 'bad' }, true],
    [{ path: '(document root)', message: "must have required property 'repo'" }, true],
    [{ path: '/models/plan', message: 'bad' }, false],
  ])('%j is %s', (violation, expected) => {
    expect(isDisqualifying(violation)).toBe(expected)
  })
})

describe('inspectRepository — tracker', () => {
  it('resolves github and lowercase defaults when no tracker is set', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n' }), ROOT)
    expect(entry).toMatchObject({ status: 'ready', config: { tracker: 'github' } })
  })

  it('is ready with a Linear team key', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n', tracker: 'linear', ticketPrefix: 'ENG' }), ROOT)
    expect(entry).toMatchObject({ status: 'ready', config: { tracker: 'linear', ticketPrefix: 'ENG' } })
  })

  it.each([
    [{ repo: 'o/n', tracker: 'linear' }, '/ticketPrefix'],
    [{ repo: 'o/n', tracker: 'jira' }, '/tracker'],
    [{ repo: 'o/n', ticketPrefix: 'a-b' }, '/ticketPrefix'],
  ])('refuses %j naming %s', async (config, path) => {
    const entry = await inspectRepository(ctxWith(config), ROOT)
    expect(entry).toMatchObject({ problem: { kind: 'config-invalid', violations: [{ path }] } })
  })
})

describe('inspectRepository — concurrency.stacking', () => {
  it('resolves to true when the config has no stacking key', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n' }), ROOT)
    expect(entry).toMatchObject({ status: 'ready', config: { concurrency: { stacking: true } } })
  })

  it('resolves a non-boolean stacking to true and reports the violation', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n', concurrency: { stacking: 'yes' } }), ROOT)
    expect(entry).toMatchObject({ status: 'ready', config: { concurrency: { stacking: true } } })
    const violations = entry.diagnostics.filter((d) => d.kind === 'schema-violations')
    expect(violations).toHaveLength(1)
  })
})

describe('inspectRepository — budgetGate', () => {
  it.each([
    [{ repo: 'o/n' }, false],
    [{ repo: 'o/n', budget: { wallClockMinutes: null } }, false],
    [{ repo: 'o/n', budget: { wallClockMinutes: 120 } }, true],
  ])('%j gives %s', async (config, expected) => {
    const entry = await inspectRepository(ctxWith(config), ROOT)
    expect(entry).toMatchObject({ status: 'ready', config: { budgetGate: expected } })
  })

  it('keeps the gate on for an invalid ceiling and reports the violation', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n', budget: { wallClockMinutes: 0 } }), ROOT)
    expect(entry).toMatchObject({ status: 'ready', config: { budgetGate: true } })
    expect(entry.diagnostics.filter((d) => d.kind === 'schema-violations')).toHaveLength(1)
  })

  it('reports the retired command fields as violations, and keeps artifacts', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n', commands: { artifacts: 'node a.mjs' } }), ROOT)
    expect(entry.diagnostics.filter((d) => d.kind === 'schema-violations')).toHaveLength(0)
    const retired = await inspectRepository(ctxWith({ repo: 'o/n', commands: { worktrees: 'node w.mjs', budget: 'node b.mjs' } }), ROOT)
    expect(retired.diagnostics.filter((d) => d.kind === 'schema-violations')).toHaveLength(1)
  })
})

describe('inspectRepository — compatibility', () => {
  it('reports update-port for a newer config the strict parse rejects', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n', portVersion: '99.0', futureKey: true, tracker: 'jira' }), ROOT)
    expect(entry).toMatchObject({ problem: { kind: 'config-invalid' }, compatibility: { state: 'update-port', repoVersion: '99.0', appVersion: APP } })
  })

  it('reports a legacy config as ready with upgrade-required', async () => {
    const entry = await inspectRepository(ctxWith({ repo: 'o/n' }), ROOT)
    expect(entry).toMatchObject({ status: 'ready', compatibility: { state: 'upgrade-required', repoVersion: '0.0' } })
  })

  it.each([
    ['0.0', legacy],
    ['2.0', current],
  ])('loads the frozen %s sample', async (version, sample) => {
    const entry = await inspect(ctxWith(sample), ROOT, '2.0')
    expect(entry).toMatchObject({ status: 'ready', compatibility: { repoVersion: version } })
    const violations = entry.diagnostics.filter((d) => d.kind === 'schema-violations')
    // The 0.0 sample carries three retired commands, which the 2.0 migration strips.
    const extra = { message: 'must NOT have additional properties' }
    expect(violations).toEqual(version === '2.0' ? [] : [{ kind: 'schema-violations', violations: [{ ...extra, path: '/commands' }, { ...extra, path: '/commands' }, { ...extra, path: '/commands' }] }])
    expect(entry.compatibility?.state).toBe(version === '0.0' ? 'upgrade-required' : 'ready')
  })
})
