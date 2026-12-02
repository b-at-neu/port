// Pure: what moving a repository from the old labels to the current seven would change, from facts already read.
import { LEGACY_LABELS } from '@/main/repos/upgrade/legacy-labels'
import type { DroppedOverride, LabelAdd, LabelChange, LabelFacts, LabelMigrationPlan, LegacyKey } from '@/types/label-migration'
import { DISPLAY_DEFAULTS, type DisplayKey, type DisplayVocabulary } from '@/utils/labels/display'

const upper = (color: string): string => color.toUpperCase()
const lower = (name: string): string => name.toLowerCase()

function defaultOf(key: DisplayKey): (typeof DISPLAY_DEFAULTS)[number] {
  const found = DISPLAY_DEFAULTS.find((def) => def.key === key)
  if (found === undefined) throw new Error(`no display default for ${key}`)
  return found
}

/** Every comparison is case-insensitive, as GitHub treats label names. */
export function planLabelMigration(target: DisplayVocabulary, facts: LabelFacts, dropped: readonly DroppedOverride[]): LabelMigrationPlan {
  const nameOf = (key: DisplayKey): string => target.labels.find((label) => label.key === key)?.name ?? defaultOf(key).name
  const targetNames = new Set(DISPLAY_DEFAULTS.map((def) => lower(nameOf(def.key))))
  const present = LEGACY_LABELS.flatMap((label) => {
    const fact = facts.old[label.key]
    return fact === null ? [] : [{ label, fact, survivor: targetNames.has(lower(fact.name)) }]
  })

  const renamed = new Map<LegacyKey, DisplayKey>()
  const changes: LabelChange[] = []
  for (const { label, fact, survivor } of present) {
    const to = label.renameTo
    if (to === null || survivor || facts.current[to] !== null) continue
    const def = defaultOf(to)
    const recolour = upper(fact.color) === upper(def.color) || def.previousColors.map(upper).includes(upper(fact.color))
    renamed.set(label.key, to)
    changes.push({ kind: 'rename', from: fact.name, to: nameOf(to), color: recolour ? def.color : null, items: fact.total })
  }

  const renamedTargets = new Set(renamed.values())
  const created = DISPLAY_DEFAULTS.filter((def) => facts.current[def.key] === null && !renamedTargets.has(def.key))
  for (const def of created) changes.push({ kind: 'create', name: nameOf(def.key), color: def.color, description: def.description })
  for (const def of DISPLAY_DEFAULTS) {
    const fact = facts.current[def.key]
    if (fact === null || renamedTargets.has(def.key) || !def.previousColors.map(upper).includes(upper(fact.color))) continue
    changes.push({ kind: 'recolour', name: fact.name, from: fact.color, to: def.color })
  }

  const wanted = new Map<string, { kind: LabelAdd['kind']; number: number; have: Set<string>; need: Set<DisplayKey> }>()
  for (const { label, fact } of present) {
    const renamedTo = renamed.get(label.key)
    for (const item of fact.items) {
      const id = `${item.kind}#${String(item.number)}`
      const entry = wanted.get(id) ?? { kind: item.kind, number: item.number, have: new Set(item.labels.map(lower)), need: new Set<DisplayKey>() }
      if (renamedTo !== undefined) entry.have.add(lower(nameOf(renamedTo)))
      else for (const successor of label.successors) entry.need.add(successor)
      wanted.set(id, entry)
    }
  }
  const adds: LabelAdd[] = []
  const counts = new Map<DisplayKey, number>()
  for (const entry of wanted.values()) {
    const missing = DISPLAY_DEFAULTS.filter((def) => entry.need.has(def.key) && !entry.have.has(lower(nameOf(def.key))))
    if (missing.length === 0) continue
    adds.push({ kind: entry.kind, number: entry.number, names: missing.map((def) => nameOf(def.key)) })
    for (const def of missing) counts.set(def.key, (counts.get(def.key) ?? 0) + 1)
  }
  adds.sort((a, b) => a.kind.localeCompare(b.kind) || a.number - b.number)

  const kept: LabelMigrationPlan['kept'][number][] = []
  for (const { label, fact, survivor } of present) {
    if (label.successors.length === 0) kept.push({ name: fact.name, reason: 'no-successor', items: fact.total })
    else if (survivor || renamed.has(label.key)) continue
    else if (fact.truncated) kept.push({ name: fact.name, reason: 'unverifiable', items: fact.total })
    else changes.push({ kind: 'delete', name: fact.name, items: fact.total })
  }

  return {
    changes,
    adds,
    addCounts: DISPLAY_DEFAULTS.flatMap((def) => (counts.has(def.key) ? [{ name: nameOf(def.key), items: counts.get(def.key) ?? 0 }] : [])),
    kept,
    dropped,
  }
}
