// Moves a legacy repository from the old labels to the current seven: plan, apply, read again, and only then delete. A re-run at any point converges, and a failed write only ever leaves old labels beside their successors.
import type { AppContext } from '@/main/app/context'
import { readLabelFacts } from '@/main/github/label-migration'
import { applyLabelOps, EMPTY_TALLY, type LabelOp } from '@/main/github/writes/label-migration'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { readAtDefaultRef } from '@/main/repos/config/harness'
import { readOwnership } from '@/main/repos/ownership'
import { planLabelMigration } from '@/main/repos/upgrade/label-plan'
import { carriedDisplayInput, legacyNamesOf, LEGACY_LABELS } from '@/main/repos/upgrade/legacy-labels'
import type { ReadyEntry } from '@/types/actions'
import type { LabelMigrationPlan, LabelMigrationPlanReply, LabelMigrationResult, LabelMigrationTally } from '@/types/label-migration'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import { parseOverrides } from '@/utils/pipeline/overrides'

type MigrationContext = Pick<AppContext, 'git' | 'fs' | 'clock' | 'githubHttp' | 'ghWrite' | 'paths'>

const CLAUDE_MD_PATH = 'CLAUDE.md'
const LISTED_ITEMS = 10

type Planned = { readonly ok: true; readonly plan: LabelMigrationPlan } | Extract<LabelMigrationPlanReply, { ok: false }>

const unreadable = (message: string): Extract<Planned, { ok: false }> => ({ ok: false, kind: 'unreadable', message })

function objectOf(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Readonly<Record<string, unknown>>) : {}
}

/** Fails closed on an unread file: an override that went unread could point the migration at the wrong label. */
async function planFor(ctx: MigrationContext, entry: ReadyEntry): Promise<Planned> {
  if (entry.config.tracker === 'linear') return { ok: false, kind: 'linear', message: 'Label migration runs on GitHub repositories only.' }

  const config = await readAtDefaultRef(ctx, entry.path, CONFIG_PATH)
  if (!config.ok) return unreadable(`Couldn't read \`${CONFIG_PATH}\` on the default branch: ${config.message}.`)
  let raw: Record<string, unknown>
  try {
    raw = objectOf(JSON.parse(config.text))
  } catch {
    return unreadable(`Couldn't read \`${CONFIG_PATH}\` on the default branch: it isn't valid JSON.`)
  }
  const claudeMd = await readAtDefaultRef(ctx, entry.path, CLAUDE_MD_PATH)
  if (!claudeMd.ok && claudeMd.kind !== 'not-found') return unreadable(`Couldn't read \`${CLAUDE_MD_PATH}\` on the default branch: ${claudeMd.message}.`)

  const entries = parseOverrides(claudeMd.ok ? claudeMd.text : '').entries
  const rawLabels = objectOf(raw.labels)
  const names = legacyNamesOf(rawLabels, entries)
  const carried = carriedDisplayInput(rawLabels, objectOf(raw.states), entries)
  const target = resolveDisplayVocabulary(carried)

  const facts = await readLabelFacts(ctx, {
    repo: { owner: entry.config.owner, name: entry.config.name },
    request: { old: LEGACY_LABELS.map((label) => ({ key: label.key, name: names[label.key] })), current: target.labels.map((label) => ({ key: label.key, name: label.name })) },
  })
  if (!facts.ok) return unreadable(`Couldn't read the repository's labels from GitHub: ${facts.message}.`)
  return { ok: true, plan: planLabelMigration(target, facts.facts, carried.dropped) }
}

export async function labelMigrationPlan(ctx: MigrationContext, entry: ReadyEntry): Promise<LabelMigrationPlanReply> {
  return planFor(ctx, entry)
}

const sum = (a: LabelMigrationTally, b: LabelMigrationTally): LabelMigrationTally => ({
  renamed: a.renamed + b.renamed,
  created: a.created + b.created,
  recoloured: a.recoloured + b.recoloured,
  itemsUpdated: a.itemsUpdated + b.itemsUpdated,
  deleted: a.deleted + b.deleted,
})

function nonDeleteOps(plan: LabelMigrationPlan): LabelOp[] {
  return [...plan.changes.filter((change) => change.kind !== 'delete'), ...plan.adds.map((item): LabelOp => ({ kind: 'add', item }))]
}

function unfinishedMessage(plan: LabelMigrationPlan): string {
  const numbers = plan.adds.map((add) => `#${String(add.number)}`)
  const listed = numbers.slice(0, LISTED_ITEMS).join(', ') + (numbers.length > LISTED_ITEMS ? ` and ${String(numbers.length - LISTED_ITEMS)} more` : '')
  const lead = plan.adds.length === 0 ? "some labels aren't in place yet" : `${listed} don't carry ${plan.addCounts.map((count) => `\`${count.name}\``).join(', ')} yet`
  return `Stopped before deleting any old label: ${lead}. Run the upgrade again to retry; nothing was removed.`
}

export async function runLabelMigration(ctx: MigrationContext, entry: ReadyEntry): Promise<LabelMigrationResult> {
  const ownership = await readOwnership(ctx, { repoRoot: entry.path, repo: entry.config.repo })
  if (ownership.kind === 'unreadable') return { ok: false, step: 'ownership', message: `Couldn't read ${ownership.path}: ${ownership.message}.`, applied: EMPTY_TALLY }

  const request = { repo: entry.config.repo, repoId: entry.id, auditDir: ctx.paths.userData }
  const first = await planFor(ctx, entry)
  if (!first.ok) return { ok: false, step: 'read', message: first.message, applied: EMPTY_TALLY }

  const written = await applyLabelOps(ctx, request, nonDeleteOps(first.plan))
  if (!written.ok) return { ok: false, step: written.op === 'delete' ? 'delete' : written.op, message: written.message, applied: written.tally }

  const second = await planFor(ctx, entry)
  if (!second.ok) return { ok: false, step: 'verify', message: second.message, applied: written.tally }
  if (nonDeleteOps(second.plan).length > 0) return { ok: false, step: 'verify', message: unfinishedMessage(second.plan), applied: written.tally }

  const deleted = await applyLabelOps(ctx, request, second.plan.changes.filter((change) => change.kind === 'delete'))
  const applied = sum(written.tally, deleted.tally)
  if (!deleted.ok) return { ok: false, step: 'delete', message: deleted.message, applied }
  return { ok: true, applied, kept: second.plan.kept }
}
