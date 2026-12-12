import { describe, expect, it } from 'vitest'
import type { Migration } from '@/main/repos/config/migrations'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { validateConfig } from '@/main/repos/config/schema'
import { probePortVersion } from '@/main/repos/config/version'
import { labelRows, planUpgrade, type PlannedFile } from '@/main/repos/upgrade/plan'
import type { LabelMigrationPlan } from '@/types/label-migration'
import legacy from '../../../../fixtures/port-config/0.0.json'
import current from '../../../../fixtures/port-config/2.0.json'

const SETTINGS = '.claude/settings.json'
const WORKFLOW = '.github/workflows/artifacts.yml'
const APPROVAL = '.github/workflows/approval-check.yml'

const facts = { integration: 'dev', production: 'main', approvalGate: false, tracker: 'github' as const, appVersion: '2.0.0', releaseRepo: 'o/port' }

type Texts = Record<string, string | null>

const legacyTexts = (extra: Texts = {}): Texts => ({ [CONFIG_PATH]: JSON.stringify(legacy), ...extra })

function run(texts: Texts, overrides: { approvalGate?: boolean } = {}) {
  const { approvalGate = false } = overrides
  return planUpgrade({ texts, facts: { ...facts, approvalGate }, from: '0.0', to: '2.0' })
}

function filesOf(texts: Texts, overrides: Parameters<typeof run>[1] = {}): readonly PlannedFile[] {
  const planned = run(texts, overrides)
  if (!planned.ok) throw new Error(planned.reason)
  return planned.files
}

const rowFor = (files: readonly PlannedFile[], path: string): PlannedFile | undefined => files.find((file) => file.path === path)

const configOf = (files: readonly PlannedFile[]): Record<string, unknown> => JSON.parse(rowFor(files, CONFIG_PATH)?.content ?? '{}') as Record<string, unknown>

describe('planUpgrade of the frozen 0.0 config', () => {
  const planned = run(legacyTexts())
  const config = planned.ok ? configOf(planned.files) : {}

  it('retires the commands and carries the label names', () => {
    expect(planned).toMatchObject({ ok: true, labels: true })
    expect(config.portVersion).toBe('2.0')
    expect(Object.keys(config.commands as object)).toEqual(expect.not.arrayContaining(['worktrees', 'budget', 'artifacts']))
    expect(config.labels).toBeUndefined()
    expect(config.states).toEqual({ planning: 'in planning' })
    expect(validateConfig(config).violations).toEqual([])
    expect(Object.keys(config.commands as object)).toEqual(expect.not.arrayContaining(['tracker', 'tick', 'forensics']))
    expect(probePortVersion(config)).toBe('2.0')
  })

  it('is safe to run twice: the output, stamped 1.7, changes only portVersion', () => {
    if (!planned.ok) throw new Error(planned.reason)
    const texts: Texts = { ...Object.fromEntries(planned.files.map((file) => [file.path, file.content])), [CONFIG_PATH]: JSON.stringify({ ...config, portVersion: '1.7' }) }
    const rerun = run(texts)
    expect(rerun).toMatchObject({ ok: true, files: [{ path: CONFIG_PATH, change: 'edit' }] })
    expect(configOf(rerun.ok ? rerun.files : [])).toEqual(config)
  })
})

describe('planUpgrade of a dev-era stamped config', () => {
  it('changes only portVersion and leaves settings and workflows alone', () => {
    const settings = JSON.stringify({ permissions: { allow: ['Bash(make *)'], deny: [] } })
    const texts = { [CONFIG_PATH]: JSON.stringify({ ...current, portVersion: '1.7' }), [SETTINGS]: settings, [WORKFLOW]: 'custom' }
    const files = filesOf(texts)
    expect(files.map((file) => file.path)).toEqual([CONFIG_PATH])
    expect(configOf(files)).toEqual(current)
  })

  it('keeps commands.artifacts, but removes retired keys and their rules', () => {
    const stamped = { ...current, portVersion: '1.7', appOnly: true, commands: { ...current.commands, artifacts: 'node a.mjs', tick: 'node t.mjs' }, extraAllow: ['Bash(node t.mjs)', 'Bash(make *)'] }
    const settings = JSON.stringify({ permissions: { allow: ['Bash(node t.mjs *)', 'Bash(make *)'], deny: [] } })
    const files = filesOf({ [CONFIG_PATH]: JSON.stringify(stamped), [SETTINGS]: settings })
    const config = configOf(files)
    expect(config.appOnly).toBeUndefined()
    expect(config.commands).toEqual({ ...current.commands, artifacts: 'node a.mjs' })
    expect(config.extraAllow).toEqual(['Bash(make *)'])
    expect((JSON.parse(rowFor(files, SETTINGS)?.content ?? '{}') as { permissions: { allow: string[] } }).permissions.allow).toEqual(['Bash(make *)'])
  })
})

describe('planUpgrade with a future 3.0 entry', () => {
  const stub = (version: '2.0' | '3.0'): Migration => ({
    version,
    kind: 'breaking',
    summary: `stub ${version}`,
    labels: false,
    apply: (state) => ({ ok: true, state: { ...state, reasons: { ...state.reasons, [CONFIG_PATH]: [...(state.reasons[CONFIG_PATH] ?? []), version] } } }),
  })
  const table = [stub('2.0'), stub('3.0')]
  const texts: Texts = { [CONFIG_PATH]: JSON.stringify(current) }

  it('runs only the 3.0 entry for a 2.1 config', () => {
    const planned = planUpgrade({ texts, facts, from: '2.1', to: '3.0', table })
    expect(planned.ok ? planned.migrations.map((migration) => migration.version) : null).toEqual(['3.0'])
  })

  it('runs both entries for a 0.0 config', () => {
    const planned = planUpgrade({ texts, facts, from: '0.0', to: '3.0', table })
    expect(planned.ok ? planned.migrations.map((migration) => migration.version) : null).toEqual(['2.0', '3.0'])
  })

  it('changes only portVersion for a 2.0 config at code version 2.1 with no 2.1 entry', () => {
    const planned = planUpgrade({ texts, facts, from: '2.0', to: '2.1', table: [stub('2.0')] })
    if (!planned.ok) throw new Error(planned.reason)
    expect(planned.migrations).toEqual([])
    expect(planned.files.map((file) => file.path)).toEqual([CONFIG_PATH])
    expect(configOf(planned.files)).toEqual({ ...current, portVersion: '2.1' })
  })
})

describe('planUpgrade files', () => {
  it('deletes the three retired scripts and keeps a command that points elsewhere', () => {
    const texts = legacyTexts({ 'scripts/port-worktrees.mjs': 'a', 'scripts/port-budget.mjs': 'b', 'scripts/port-artifacts.mjs': 'c' })
    const files = filesOf(texts)
    expect(files.filter((file) => file.change === 'delete').map((file) => file.path).sort()).toEqual(['scripts/port-artifacts.mjs', 'scripts/port-budget.mjs', 'scripts/port-worktrees.mjs'])
    const elsewhere = { ...legacy, commands: { ...legacy.commands, budget: 'node tools/budget.mjs' } }
    const kept = filesOf({ [CONFIG_PATH]: JSON.stringify(elsewhere) })
    expect(kept.some((file) => file.change === 'delete')).toBe(false)
    expect(Object.keys(configOf(kept).commands as object)).not.toContain('budget')
  })

  it('removes the retired rules and keeps the repository’s own', () => {
    const settings = JSON.stringify({ permissions: { allow: ['Bash(make *)', 'Bash(node scripts/port-budget.mjs *)', 'Bash(node scripts/port-artifacts.mjs check *)'], deny: [] } })
    const texts = legacyTexts({ [SETTINGS]: settings })
    const allow = (JSON.parse(rowFor(filesOf(texts), SETTINGS)?.content ?? '{}') as { permissions: { allow: string[] } }).permissions.allow
    expect(allow).toContain('Bash(make *)')
    expect(allow).not.toContain('Bash(node scripts/port-budget.mjs *)')

    const withAllow = { ...legacy, extraAllow: ['Bash(make *)', 'Bash(node scripts/port-budget.mjs *)'] }
    expect(configOf(filesOf({ [CONFIG_PATH]: JSON.stringify(withAllow) })).extraAllow).toEqual(['Bash(make *)'])
  })

  it('retires an existing tracker command and adds none', () => {
    expect(configOf(filesOf(legacyTexts())).commands).not.toHaveProperty('tracker')

    const tracked = { ...legacy, commands: { ...legacy.commands, tracker: 'node scripts/port-tracker.mjs' } }
    const files = filesOf({ [CONFIG_PATH]: JSON.stringify(tracked) })
    expect(configOf(files).commands).not.toHaveProperty('tracker')
    expect(rowFor(files, 'scripts/port-tracker.mjs')).toBeUndefined()
  })

  it.each<[string, Texts, boolean, 'edit' | undefined]>([
    ['an absent artifacts workflow is not created', {}, false, undefined],
    ['a present artifacts workflow is updated', { [WORKFLOW]: 'old' }, false, 'edit'],
  ])('%s', (_name, extra, approvalGate, change) => {
    expect(rowFor(filesOf(legacyTexts(extra), { approvalGate }), WORKFLOW)?.change).toBe(change)
  })

  it.each<[string, boolean, 'edit' | undefined]>([
    ['the gate on updates the approval check', true, 'edit'],
    ['the gate off leaves it', false, undefined],
  ])('%s', (_name, approvalGate, change) => {
    expect(rowFor(filesOf(legacyTexts({ [APPROVAL]: 'old' }), { approvalGate }), APPROVAL)?.change).toBe(change)
  })
})

describe('planUpgrade refusals', () => {
  it.each<[string, Texts]>([
    ['invalid config JSON', { [CONFIG_PATH]: '{' }],
    ['an absent config', { [CONFIG_PATH]: null }],
    ['a settings file with a non-list allow', legacyTexts({ [SETTINGS]: '{"permissions":{"allow":"x"}}' })],
    ['an unsafe carried label name', legacyTexts({ [WORKFLOW]: 'old', 'CLAUDE.md': '<!-- port-overrides:begin -->\n```port-overrides\nlabels.port = bad`name  # why\n```\n<!-- port-overrides:end -->\n' })],
  ])('refuses %s', (_name, texts) => {
    expect(run(texts)).toMatchObject({ ok: false })
  })

  it('refuses a migration that introduces a schema violation, but not one the config already had', () => {
    const breaking: Migration = { version: '2.1', kind: 'additive', summary: 'x', labels: false, apply: (state) => ({ ok: true, state: { ...state, config: { ...state.config, reviewCycleCap: 'many' } } }) }
    const base = { texts: { [CONFIG_PATH]: JSON.stringify({ repo: 'o/a', portVersion: '2.0' }) }, facts, from: '2.0' as const, to: '2.1' as const }
    expect(planUpgrade({ ...base, table: [breaking] })).toMatchObject({ ok: false })
    const already = { [CONFIG_PATH]: JSON.stringify({ repo: 'o/a', portVersion: '2.0', reviewCycleCap: 'many' }) }
    expect(planUpgrade({ ...base, texts: already, table: [breaking] })).toMatchObject({ ok: true })
  })
})

describe('labelRows', () => {
  const plan: LabelMigrationPlan = {
    changes: [
      { kind: 'rename', from: 'claude', to: 'port', color: null, items: 4 },
      { kind: 'create', name: 'queued', color: 'AAAAAA', description: 'd' },
      { kind: 'recolour', name: 'approved', from: 'a', to: 'b' },
      { kind: 'delete', name: 'ready', items: 2 },
    ],
    adds: [],
    addCounts: [{ name: 'planning', items: 6 }],
    kept: [
      { name: 'auto plan', reason: 'no-successor', items: 1 },
      { name: 'blocked', reason: 'unverifiable', items: 101 },
    ],
    dropped: [{ key: 'ready', value: 'queued', source: 'config' }],
  }

  it('maps each change to its badge in execution order and puts the rest in notes', () => {
    const { changes, notes } = labelRows(plan)
    expect(changes.map((row) => row.badge)).toEqual(['rename', 'create', 'edit', 'edit', 'delete'])
    expect(changes.every((row) => row.target === 'label')).toBe(true)
    expect(notes).toHaveLength(3)
  })
})
