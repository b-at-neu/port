// The 18 labels port used before the display vocabulary, and where each one goes.
import type { DroppedOverride, LegacyKey } from '@/types/label-migration'
import { LABEL_MAP_KEYS, STATE_MAP_KEYS, type DisplayKey, type DisplayVocabularyInput } from '@/utils/labels/display'
import type { OverrideEntry } from '@/utils/pipeline/overrides'

export interface LegacyLabel {
  readonly key: LegacyKey
  readonly name: string
  /** The colour the label had when port created it, as GitHub stores it. */
  readonly color: string
  readonly successors: readonly DisplayKey[]
  /** The successor this label is renamed into, keeping its open tickets. */
  readonly renameTo: DisplayKey | null
}

export const LEGACY_LABELS: readonly LegacyLabel[] = [
  { key: 'marker', name: 'claude', color: 'D97757', successors: ['port'], renameTo: 'port' },
  { key: 'autoPlan', name: 'auto plan', color: '57606A', successors: [], renameTo: null },
  { key: 'ready', name: 'ready', color: 'D8B4FE', successors: ['planning'], renameTo: null },
  { key: 'planChangesRequested', name: 'plan changes requested', color: 'C084FC', successors: ['planning'], renameTo: null },
  { key: 'planApproved', name: 'plan approved', color: '93C5FD', successors: ['implementing'], renameTo: null },
  { key: 'readyForReview', name: 'ready for review', color: 'FACC15', successors: ['reviewing'], renameTo: null },
  { key: 'needsRevision', name: 'needs revision', color: 'F9A8D4', successors: ['revising'], renameTo: null },
  { key: 'refreshBranch', name: 'refresh branch', color: 'D4D4D8', successors: ['revising'], renameTo: null },
  { key: 'planning', name: 'planning', color: '9333EA', successors: ['planning'], renameTo: null },
  { key: 'inProgress', name: 'in progress', color: '2563EB', successors: ['implementing'], renameTo: 'implementing' },
  { key: 'reviewing', name: 'reviewing', color: 'A68500', successors: ['reviewing'], renameTo: null },
  { key: 'revising', name: 'revising', color: 'D61F8A', successors: ['revising'], renameTo: null },
  { key: 'refreshing', name: 'refreshing', color: '71717A', successors: ['revising'], renameTo: null },
  { key: 'planReview', name: 'plan review', color: '6B21A8', successors: ['planning', 'needsYou'], renameTo: null },
  { key: 'blocked', name: 'blocked', color: 'DC2626', successors: ['implementing', 'needsYou'], renameTo: null },
  { key: 'needsHuman', name: 'needs human', color: '991B1B', successors: ['needsYou'], renameTo: 'needsYou' },
  { key: 'prOpened', name: 'pr opened', color: '16A34A', successors: [], renameTo: null },
  { key: 'approved', name: 'approved', color: '166534', successors: ['approved'], renameTo: null },
]

/** Old keys whose override has exactly one successor, and the display map that successor lives in. */
const CARRIED: readonly { readonly from: LegacyKey; readonly map: 'labels' | 'states'; readonly to: DisplayKey }[] = [
  { from: 'marker', map: 'labels', to: 'port' },
  { from: 'needsHuman', map: 'labels', to: 'needsYou' },
  { from: 'inProgress', map: 'states', to: 'implementing' },
  { from: 'planning', map: 'states', to: 'planning' },
  { from: 'reviewing', map: 'states', to: 'reviewing' },
  { from: 'revising', map: 'states', to: 'revising' },
  { from: 'approved', map: 'states', to: 'approved' },
]

const LABEL_PREFIX = 'labels.'

function nonBlank(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

/** The last `labels.<key> = <v>` entry for `key`, which wins over everything else. */
function claudeMdValue(entries: readonly OverrideEntry[], key: string): string | null {
  const matching = entries.filter((entry) => entry.op === '=' && entry.path === `${LABEL_PREFIX}${key}`)
  return matching.at(-1)?.rawValue ?? null
}

/** The name each old label has in this repository: a `CLAUDE.md` entry, then the config value, then the default. */
export function legacyNamesOf(rawLabels: Readonly<Record<string, unknown>>, overrideEntries: readonly OverrideEntry[]): Record<LegacyKey, string> {
  const names = {} as Record<LegacyKey, string>
  for (const label of LEGACY_LABELS) names[label.key] = claudeMdValue(overrideEntries, label.key) ?? nonBlank(rawLabels[label.key]) ?? label.name
  return names
}

export interface CarriedDisplayInput extends DisplayVocabularyInput {
  readonly labels: Readonly<Record<string, unknown>>
  readonly states: Readonly<Record<string, unknown>>
  readonly overrides: Readonly<Partial<Record<DisplayKey, string>>>
  readonly dropped: readonly DroppedOverride[]
}

/** Carries each old override to its one-to-one successor; a value already set under the new key wins, and every other non-default override is reported as dropped. */
export function carriedDisplayInput(rawLabels: Readonly<Record<string, unknown>>, rawStates: Readonly<Record<string, unknown>>, overrideEntries: readonly OverrideEntry[]): CarriedDisplayInput {
  const labels: Record<string, unknown> = {}
  const states: Record<string, unknown> = {}
  const overrides: Partial<Record<DisplayKey, string>> = {}
  for (const [key, value] of Object.entries(rawLabels)) if (key === 'port' || key === 'needsYou') labels[key] = value
  for (const [key, value] of Object.entries(rawStates)) states[key] = value
  for (const entry of overrideEntries) {
    if (entry.op !== '=') continue
    const [section, key] = entry.path.split('.') as [string, DisplayKey | undefined]
    const allowed = section === 'labels' ? LABEL_MAP_KEYS : section === 'states' ? STATE_MAP_KEYS : []
    if (key !== undefined && allowed.includes(key)) overrides[key] = entry.rawValue
  }

  const dropped: DroppedOverride[] = []
  for (const label of LEGACY_LABELS) {
    const fromConfig = nonBlank(rawLabels[label.key])
    const fromClaudeMd = claudeMdValue(overrideEntries, label.key)
    const carried = CARRIED.find((entry) => entry.from === label.key)
    const sources = [
      { source: 'config' as const, value: fromConfig },
      { source: 'CLAUDE.md' as const, value: fromClaudeMd },
    ]
    for (const { source, value } of sources) {
      if (value === null || value.toLowerCase() === label.name.toLowerCase()) continue
      if (carried === undefined) {
        dropped.push({ key: label.key, value, source })
      } else if (source === 'config') {
        const target = carried.map === 'labels' ? labels : states
        if (target[carried.to] === undefined) target[carried.to] = value
      } else if (overrides[carried.to] === undefined) {
        overrides[carried.to] = value
      }
    }
  }
  return { labels, states, overrides, dropped }
}
