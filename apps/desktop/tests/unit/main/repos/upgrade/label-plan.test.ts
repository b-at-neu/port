import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { planLabelMigration } from '@/main/repos/upgrade/label-plan'
import { carriedDisplayInput, legacyNamesOf, LEGACY_LABELS } from '@/main/repos/upgrade/legacy-labels'
import type { LabelFact, LabelFacts, LegacyKey, MigrationItem, OldLabelFact } from '@/types/label-migration'
import { DISPLAY_DEFAULTS, DISPLAY_KEYS, resolveDisplayVocabulary, type DisplayKey } from '@/utils/labels/display'
import { parseOverrides } from '@/utils/pipeline/overrides'

interface LegacyFile {
  readonly labels: readonly { readonly key: string; readonly name: string; readonly color: string }[]
}

const legacyFile = JSON.parse(readFileSync(new URL('../../../../../../../plugins/port/data/labels.legacy.json', import.meta.url), 'utf8')) as LegacyFile
const legacyColor = (key: LegacyKey): string => legacyFile.labels.find((label) => label.key === key)?.color ?? ''
const defaultColor = (key: DisplayKey): string => DISPLAY_DEFAULTS.find((def) => def.key === key)?.color ?? ''
const defaultName = (key: DisplayKey): string => DISPLAY_DEFAULTS.find((def) => def.key === key)?.name ?? ''
const target = resolveDisplayVocabulary({})

const issue = (number: number, ...labels: string[]): MigrationItem => ({ kind: 'issue', number, labels })
const pull = (number: number, ...labels: string[]): MigrationItem => ({ kind: 'pull-request', number, labels })

interface OldSpec {
  readonly color?: string
  readonly items?: readonly MigrationItem[]
  readonly total?: number
  readonly truncated?: boolean
}

function oldFact(key: LegacyKey, spec: OldSpec = {}): OldLabelFact {
  const items = spec.items ?? []
  const name = LEGACY_LABELS.find((label) => label.key === key)?.name ?? ''
  return { name, color: spec.color ?? legacyColor(key), items, total: spec.total ?? items.length, truncated: spec.truncated ?? false }
}

function factsOf(old: Partial<Record<LegacyKey, OldSpec>>, current: Partial<Record<DisplayKey, string>>): LabelFacts {
  const oldFacts = Object.fromEntries(LEGACY_LABELS.map((label) => [label.key, old[label.key] === undefined ? null : oldFact(label.key, old[label.key])]))
  const currentFacts = Object.fromEntries(DISPLAY_KEYS.map((key): [DisplayKey, LabelFact] => [key, current[key] === undefined ? null : { name: defaultName(key), color: current[key] }]))
  return { old: oldFacts as LabelFacts['old'], current: currentFacts as LabelFacts['current'] }
}

const allCurrent = Object.fromEntries(DISPLAY_KEYS.map((key) => [key, defaultColor(key)])) as Record<DisplayKey, string>

const plan = (facts: LabelFacts) => planLabelMigration(target, facts, [])

describe('planLabelMigration', () => {
  it('migrates a fresh legacy repository', () => {
    const old = Object.fromEntries(LEGACY_LABELS.map((label, index) => [label.key, { items: [issue(index + 1, label.name)] }])) as Partial<Record<LegacyKey, OldSpec>>
    const survivors = { planning: legacyColor('planning'), reviewing: legacyColor('reviewing'), revising: legacyColor('revising'), approved: legacyColor('approved') }
    const result = plan(factsOf(old, survivors))

    expect(result.changes.filter((change) => change.kind === 'rename')).toMatchObject([
      { from: 'claude', to: 'port', color: '172554' },
      { from: 'in progress', to: 'implementing', color: '2563EB' },
      { from: 'needs human', to: 'needs you', color: 'DC2626' },
    ])
    expect(result.changes.filter((change) => change.kind === 'create')).toEqual([])
    expect(result.changes.filter((change) => change.kind === 'recolour')).toEqual([{ kind: 'recolour', name: 'approved', from: '166534', to: '16A34A' }])
    expect(result.changes.filter((change) => change.kind === 'delete').map((change) => change.name)).toHaveLength(9)
    expect(result.kept).toMatchObject([
      { name: 'auto plan', reason: 'no-successor' },
      { name: 'pr opened', reason: 'no-successor' },
    ])
    expect(result.adds).toHaveLength(9)
  })

  it('creates the missing labels and deletes nothing', () => {
    const result = plan(factsOf({}, { port: defaultColor('port'), needsYou: defaultColor('needsYou'), planning: defaultColor('planning'), reviewing: defaultColor('reviewing') }))
    expect(result.changes.map((change) => change.kind)).toEqual(['create', 'create', 'create'])
    expect(result.adds).toEqual([])
  })

  it('adds the marker and deletes the old one when port already exists', () => {
    const result = plan(factsOf({ marker: { items: [issue(4, 'claude')] } }, allCurrent))
    expect(result.changes).toEqual([{ kind: 'delete', name: 'claude', items: 1 }])
    expect(result.adds).toEqual([{ kind: 'issue', number: 4, names: ['port'] }])
  })

  it('keeps a custom colour when renaming', () => {
    const result = plan(factsOf({ inProgress: { color: 'ABCDEF', items: [issue(1)] } }, { ...allCurrent, implementing: undefined }))
    expect(result.changes[0]).toEqual({ kind: 'rename', from: 'in progress', to: 'implementing', color: null, items: 1 })
    expect(result.adds).toEqual([])
  })

  it.each([
    ['a plan review issue', 'planReview' as const, issue(7), ['needs you', 'planning']],
    ['a blocked pull request', 'blocked' as const, pull(9), ['needs you', 'implementing']],
  ])('gives %s both successors in one add', (_name, key, item, names) => {
    const result = plan(factsOf({ [key]: { items: [item] } }, allCurrent))
    expect(result.adds).toEqual([{ kind: item.kind, number: item.number, names }])
  })

  it('adds for a truncated label but never deletes it', () => {
    const result = plan(factsOf({ ready: { items: [issue(1), issue(2)], total: 250, truncated: true } }, allCurrent))
    expect(result.adds).toHaveLength(2)
    expect(result.changes).toEqual([])
    expect(result.kept).toEqual([{ name: 'ready', reason: 'unverifiable', items: 250 }])
  })

  it('plans nothing for a migrated repository', () => {
    expect(plan(factsOf({}, allCurrent))).toMatchObject({ changes: [], adds: [], kept: [] })
  })

  it('only deletes once the successors are on the items', () => {
    const result = plan(factsOf({ ready: { items: [issue(1, 'planning')] } }, allCurrent))
    expect(result.adds).toEqual([])
    expect(result.changes).toEqual([{ kind: 'delete', name: 'ready', items: 1 }])
  })
})

describe('legacy label names', () => {
  it('reads a config override as the old name and carries it to its successor', () => {
    const labels = { inProgress: 'wip' }
    expect(legacyNamesOf(labels, []).inProgress).toBe('wip')
    expect(carriedDisplayInput(labels, {}, []).states).toEqual({ implementing: 'wip' })
  })

  it('lets a CLAUDE.md entry win, and reports a one-to-many override as dropped', () => {
    const { entries } = parseOverrides('<!-- port-overrides:begin -->\n```port-overrides\nlabels.ready = queued  # our queue label\n```\n<!-- port-overrides:end -->')
    expect(legacyNamesOf({ ready: 'todo' }, entries).ready).toBe('queued')
    expect(carriedDisplayInput({}, {}, entries).dropped).toEqual([{ key: 'ready', value: 'queued', source: 'CLAUDE.md' }])
  })

  it('keeps a value already set under the new key', () => {
    expect(carriedDisplayInput({ inProgress: 'wip' }, { implementing: 'building' }, []).states).toEqual({ implementing: 'building' })
  })

  it('matches the legacy label data the plugin ships', () => {
    expect(LEGACY_LABELS.map((label) => ({ key: label.key, name: label.name }))).toEqual(legacyFile.labels.map((label) => ({ key: label.key, name: label.name })))
  })
})
