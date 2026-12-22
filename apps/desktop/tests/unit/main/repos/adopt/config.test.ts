import { describe, expect, it } from 'vitest'
import { buildConfig } from '@/main/repos/adopt/config'
import { validateConfig } from '@/main/repos/config/schema'
import type { AdoptForm } from '@/utils/adoption'
import { CODE_VERSION, PLUGIN_SEMVER } from '../../../../support/versions'

const form: AdoptForm = {
  repo: 'acme/widgets',
  tracker: 'github',
  ticketPrefix: null,
  integration: 'dev',
  production: 'main',
  packageManager: 'pnpm',
  bootstrap: ['pnpm install'],
  checks: [{ run: 'pnpm test', fix: null }],
  modules: { approvalGate: true, release: true, scope: true },
}

function config(overrides: Partial<AdoptForm>) {
  const built = buildConfig({ ...form, ...overrides }, '1.6')
  return built.ok ? (JSON.parse(built.content) as Record<string, unknown>) : built
}

describe('parity with the plugin config writer', () => {
  const rows: [string, AdoptForm][] = [
    ['GitHub two-branch', form],
    ['single branch with release off', { ...form, production: null, modules: { ...form.modules, release: false } }],
    ['Linear with a prefix', { ...form, tracker: 'linear', ticketPrefix: 'ENG', bootstrap: [], checks: [] }],
  ]
  it.each(rows)('%s', async (_name, answers) => {
    // @ts-expect-error config.mjs ships without a declaration file
    const plugin = (await import('../../../../../../../plugins/port/tools/config.mjs')) as { render: (answers: unknown, version: string) => { ok: boolean; content: string } }
    const { render } = plugin
    const built = buildConfig(answers, CODE_VERSION)
    const written = render(answers, PLUGIN_SEMVER)
    expect(written.ok).toBe(true)
    expect(built.ok && built.content).toBe(written.content)
  })
})

describe('buildConfig', () => {
  it('builds the expected object for a two-branch GitHub form', () => {
    const built = buildConfig(form, '1.6')
    expect(built).toMatchObject({ ok: true, change: 'create', path: '.claude/port.config.json', summary: 'Create `.claude/port.config.json` for port 1.6: GitHub issues, `dev` → `main`' })
    expect(built.ok && JSON.parse(built.content)).toEqual({
      $schema: 'https://raw.githubusercontent.com/port-ai-app/port/main/schema/port.config.schema.json',
      portVersion: '1.6',
      tracker: 'github',
      repo: 'acme/widgets',
      branches: { integration: 'dev', production: 'main' },
      commands: { bootstrap: ['pnpm install'], checks: [{ run: 'pnpm test', fix: null }] },
      modules: { approvalGate: true, release: true, scope: true },
    })
  })

  it('carries the ticket prefix for Linear', () => {
    expect(config({ tracker: 'linear', ticketPrefix: 'ENG' })).toMatchObject({ tracker: 'linear', ticketPrefix: 'ENG' })
    const built = buildConfig({ ...form, tracker: 'linear', ticketPrefix: 'ENG' }, '1.6')
    expect(built.ok && built.summary).toContain('Linear issues (`ENG`)')
  })

  it('refuses Linear without a team key', () => {
    const built = buildConfig({ ...form, tracker: 'linear' }, '1.6')
    expect(!built.ok && built.reason).toContain('/ticketPrefix')
  })

  it.each([
    ['single branch without release', { production: null, modules: { ...form.modules, release: false } }, true],
    ['single branch with release', { production: null }, false],
    ['same branch twice', { production: 'dev' }, false],
  ] as const)('%s', (_name, overrides, ok) => {
    expect(buildConfig({ ...form, ...overrides }, '1.6').ok).toBe(ok)
  })

  it('names the pointer when a single branch keeps release on', () => {
    const single = buildConfig({ ...form, production: null }, '1.6')
    expect(!single.ok && single.reason).toContain('/modules/release')
    expect(config({ production: 'dev' })).toMatchObject({ reason: '`branches.integration` and `branches.production` are both `dev`. Pick a different release branch, or use one branch.' })
  })

  it('leaves out empty bootstrap and checks, and never writes the retired commands', () => {
    const built = config({ bootstrap: [], checks: [] }) as { commands?: Record<string, unknown> }
    expect(Object.keys(built.commands ?? {})).toEqual([])
    expect(JSON.stringify(built)).not.toMatch(/artifacts|worktrees|budget|port-tracker/)
    expect(validateConfig(built).violations).toEqual([])
  })
})
