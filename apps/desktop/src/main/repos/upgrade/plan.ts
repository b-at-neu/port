// Pure: the migrations a repository still needs, folded over the texts read at the integration head, and what each path would become.
import { MIGRATIONS, pendingMigrations, type Migration, type UpgradeFacts, type UpgradeState } from '@/main/repos/config/migrations'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { validateConfig } from '@/main/repos/config/schema'
import type { LabelMigrationPlan } from '@/types/label-migration'
import type { UpgradeChange } from '@/types/upgrade'
import { isRecord } from '@/utils/guards'
import { parseOverrides } from '@/utils/pipeline/overrides'
import type { PortVersion } from '@/utils/repos'

export const CLAUDE_MD_PATH = 'CLAUDE.md'

export interface PlannedFile {
  readonly path: string
  readonly change: 'create' | 'edit' | 'delete'
  /** `null` deletes the path. */
  readonly content: string | null
  readonly reason: string
}

export type UpgradePlan =
  | {
      readonly ok: true
      readonly files: readonly PlannedFile[]
      readonly labels: boolean
      readonly migrations: readonly Migration[]
      readonly sources: { readonly config: Readonly<Record<string, unknown>>; readonly claudeMd: string | null }
    }
  | { readonly ok: false; readonly reason: string }

const refuse = (reason: string): UpgradePlan => ({ ok: false, reason })

function parseConfig(text: string | null): Record<string, unknown> | null {
  if (text === null) return null
  try {
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** The version sits at the top, after `$schema`. */
function withVersion(config: Readonly<Record<string, unknown>>, to: PortVersion): Record<string, unknown> {
  const rest = { ...config }
  delete rest.$schema
  delete rest.portVersion
  return { ...(config.$schema === undefined ? {} : { $schema: config.$schema }), portVersion: to, ...rest }
}

function changeOf(base: string | null, text: string | null): PlannedFile['change'] | null {
  if (base === null) return text === null ? null : 'create'
  if (text === null) return 'delete'
  return base === text ? null : 'edit'
}

function reasonOf(change: PlannedFile['change'], path: string, fragments: readonly string[]): string {
  const joined = fragments.join('; ')
  if (path === CONFIG_PATH) return `Update \`${path}\`: ${joined}`
  if (change === 'delete') return `Delete \`${path}\`: ${joined}`
  return joined === '' ? `${change === 'create' ? 'Add' : 'Update'} \`${path}\`` : joined
}

export function planUpgrade(params: {
  readonly texts: Readonly<Record<string, string | null>>
  readonly facts: Omit<UpgradeFacts, 'overrideEntries'>
  readonly from: PortVersion
  readonly to: PortVersion
  readonly table?: readonly Migration[]
}): UpgradePlan {
  const { texts, from, to, table = MIGRATIONS } = params
  const source = parseConfig(texts[CONFIG_PATH] ?? null)
  if (source === null) return refuse(`\`${CONFIG_PATH}\` isn't a JSON object on \`${params.facts.integration}\`, so port can't upgrade it.`)

  const claudeMd = texts[CLAUDE_MD_PATH] ?? null
  const facts: UpgradeFacts = { ...params.facts, overrideEntries: parseOverrides(claudeMd ?? '').entries }
  const migrations = pendingMigrations(table, from, to)

  let state: UpgradeState = { config: source, texts: { ...texts }, reasons: {} }
  for (const migration of migrations) {
    const applied = migration.apply(state, facts)
    if (!applied.ok) return refuse(applied.reason)
    state = applied.state
  }

  const config = withVersion(state.config, to)
  const known = new Set(validateConfig(source).violations.map((violation) => violation.path))
  const introduced = validateConfig(config).violations.find((violation) => !known.has(violation.path))
  if (introduced !== undefined) return refuse(`The upgraded config wouldn't validate: ${introduced.path} ${introduced.message}.`)

  const finalTexts = { ...state.texts, [CONFIG_PATH]: `${JSON.stringify(config, null, 2)}\n` }
  const reasons: Readonly<Record<string, readonly string[]>> = { ...state.reasons, [CONFIG_PATH]: [`set \`portVersion\` to ${to}`, ...(state.reasons[CONFIG_PATH] ?? [])] }
  const files = Object.entries(finalTexts).flatMap(([path, text]): PlannedFile[] => {
    const change = changeOf(texts[path] ?? null, text)
    return change === null ? [] : [{ path, change, content: text, reason: reasonOf(change, path, reasons[path] ?? []) }]
  })
  return { ok: true, files, labels: migrations.some((migration) => migration.labels), migrations, sources: { config: source, claudeMd } }
}

const items = (count: number): string => `${count} open item${count === 1 ? '' : 's'}`

/** The label step as upgrade-card rows, in the order it runs: renames, creates and recolours, then adds, then deletes. */
export function labelRows(plan: LabelMigrationPlan): { readonly changes: readonly UpgradeChange[]; readonly notes: readonly string[] } {
  const row = (badge: UpgradeChange['badge'], name: string, reason: string): UpgradeChange => ({ target: 'label', badge, name, reason })
  const before = plan.changes.flatMap((change): UpgradeChange[] => {
    if (change.kind === 'rename') return [row('rename', `\`${change.from}\` → \`${change.to}\``, `keeps its ${items(change.items)}`)]
    if (change.kind === 'create') return [row('create', change.name, 'new port label')]
    if (change.kind === 'recolour') return [row('edit', change.name, "recolour to port's current colour")]
    return []
  })
  const adds = plan.addCounts.map((count) => row('edit', count.name, `add to ${items(count.items)}`))
  const deletes = plan.changes.flatMap((change): UpgradeChange[] => (change.kind === 'delete' ? [row('delete', change.name, 'every open item carries its replacement')] : []))
  const notes = [
    ...plan.kept.map((kept) => (kept.reason === 'no-successor' ? `\`${kept.name}\` has no replacement, so it stays.` : `\`${kept.name}\` has more than 100 open items, so it stays until a re-run sees fewer.`)),
    ...plan.dropped.map((dropped) => `The override \`labels.${dropped.key} = ${dropped.value}\` (${dropped.source}) has no single replacement and is dropped.`),
  ]
  return { changes: [...before, ...adds, ...deletes], notes }
}
