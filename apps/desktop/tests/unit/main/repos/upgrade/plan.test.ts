import { describe, expect, it } from 'vitest'
import { TRACKER_ALLOW, TRACKER_COMMAND, TRACKER_SCRIPT_PATH, trackerScript } from '@/main/repos/adopt/assets'
import type { Migration } from '@/main/repos/config/migrations'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { validateConfig } from '@/main/repos/config/schema'
import { probePortVersion } from '@/main/repos/config/version'
import { labelRows, planUpgrade, type PlannedFile } from '@/main/repos/upgrade/plan'
import type { LabelMigrationPlan } from '@/types/label-migration'
import legacy from '../../../../fixtures/port-config/0.0.json'

const SETTINGS = '.claude/settings.json'
const WORKFLOW = '.github/workflows/artifacts.yml'
const APPROVAL = '.github/workflows/approval-check.yml'

const facts = { integration: 'dev', production: 'main', approvalGate: false, tracker: 'github' as const, appVersion: '1.6.4', releaseRepo: 'o/port' }

type Texts = Record<string, string | null>

const legacyTexts = (extra: Texts = {}): Texts => ({ [CONFIG_PATH]: JSON.stringify(legacy), ...extra })

function run(texts: Texts, overrides: { from?: '0.0' | '1.6'; to?: '1.6' | '1.7'; approvalGate?: boolean } = {}) {
  const { from = '0.0', to = '1.6', approvalGate = false } = overrides
  return planUpgrade({ texts, facts: { ...facts, approvalGate }, from, to })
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
    expect(config.portVersion).toBe('1.6')
    expect(Object.keys(config.commands as object)).toEqual(expect.not.arrayContaining(['worktrees', 'budget', 'artifacts']))
    expect(config.labels).toBeUndefined()
    expect(config.states).toEqual({ planning: 'in planning' })
    expect(validateConfig(config).violations).toEqual([])
    expect(probePortVersion(config)).toBe('1.6')
  })
})

describe('planUpgrade files', () => {
  it('deletes the three retired scripts and keeps a command that points elsewhere', () => {
    const texts = legacyTexts({ 'scripts/port-worktrees.mjs': 'a', 'scripts/port-budget.mjs': 'b', 'scripts/port-artifacts.mjs': 'c' })
    const files = filesOf(texts)
    expect(files.filter((file) => file.change === 'delete').map((file) => file.path).sort()).toEqual(['scripts/port-artifacts.mjs', 'scripts/port-budget.mjs', 'scripts/port-worktrees.mjs'])
    const elsewhere = { ...legacy, commands: { ...legacy.commands, budget: 'node plugins/port/tools/budget.mjs' } }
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
    expect(configOf(filesOf({ [CONFIG_PATH]: JSON.stringify(withAllow) })).extraAllow).toEqual(['Bash(make *)', TRACKER_ALLOW])
  })

  it.each<[string, Texts, 'create' | 'edit' | null]>([
    ['an absent tracker script is created', {}, 'create'],
    ['a current tracker script is left alone', { [TRACKER_SCRIPT_PATH]: trackerScript }, null],
  ])('tracker: %s', (_name, extra, change) => {
    const config = { ...legacy, commands: { ...legacy.commands, tracker: TRACKER_COMMAND } }
    const files = filesOf({ [CONFIG_PATH]: JSON.stringify(config), ...extra })
    expect(rowFor(files, TRACKER_SCRIPT_PATH)?.change ?? null).toBe(change)
  })

  it('adds the tracker command, its allow rule and script, and leaves a custom tracker command', () => {
    const files = filesOf(legacyTexts())
    expect(configOf(files)).toMatchObject({ commands: { tracker: TRACKER_COMMAND }, extraAllow: [TRACKER_ALLOW] })
    expect(rowFor(files, TRACKER_SCRIPT_PATH)?.change).toBe('create')

    const custom = { ...legacy, commands: { ...legacy.commands, tracker: 'node plugins/port/tools/tracker.mjs' } }
    const customFiles = filesOf({ [CONFIG_PATH]: JSON.stringify(custom) })
    expect(configOf(customFiles).commands).toMatchObject({ tracker: 'node plugins/port/tools/tracker.mjs' })
    expect(rowFor(customFiles, TRACKER_SCRIPT_PATH)).toBeUndefined()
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

describe('planUpgrade same-major', () => {
  it('is one config edit and no label step', () => {
    const planned = run({ [CONFIG_PATH]: JSON.stringify({ repo: 'o/a', portVersion: '1.6' }) }, { from: '1.6', to: '1.7' })
    expect(planned).toMatchObject({ ok: true, labels: false, files: [{ path: CONFIG_PATH, change: 'edit' }] })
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
    const breaking: Migration = { version: '1.7', kind: 'additive', summary: 'x', labels: false, apply: (state) => ({ ok: true, state: { ...state, config: { ...state.config, reviewCycleCap: 'many' } } }) }
    const base = { texts: { [CONFIG_PATH]: JSON.stringify({ repo: 'o/a', portVersion: '1.6' }) }, facts, from: '1.6' as const, to: '1.7' as const }
    expect(planUpgrade({ ...base, table: [breaking] })).toMatchObject({ ok: false })
    const already = { [CONFIG_PATH]: JSON.stringify({ repo: 'o/a', portVersion: '1.6', reviewCycleCap: 'many' }) }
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
