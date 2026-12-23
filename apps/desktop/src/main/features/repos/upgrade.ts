// `repos.upgradePlan` and `repos.upgrade`: the plan is read and built at the integration head, the labels are migrated, and one pull request carries every file change. Nothing is written until the read and plan phases have passed; label changes already made are never rolled back.
import type { AppContext } from '@/main/app/context'
import { configTicket } from '@/main/features/repos/config-ticket'
import { labelMigrationPlan, runLabelMigration } from '@/main/features/repos/label-migration'
import { readAdoptBase, UPGRADE_BRANCH, type AdoptBaseRead } from '@/main/github/adopt-base'
import { appendAudit } from '@/main/github/writes/audit'
import { proposeUpgrade } from '@/main/github/writes/upgrade'
import { runConfigChecks } from '@/main/repos/checks/pass'
import { SETTINGS_PATH } from '@/main/repos/adopt/settings'
import { APPROVAL_CHECK_PATH, ARTIFACTS_WORKFLOW_PATH } from '@/main/repos/adopt/workflows'
import { CONFIG_PATH } from '@/main/repos/config/paths'
import { MIGRATIONS } from '@/main/repos/config/migrations'
import { codeConfigVersion, compareVersions, probePortVersion } from '@/main/repos/config/version'
import { RETIRED_SCRIPTS } from '@/main/repos/upgrade/legacy'
import { CLAUDE_MD_PATH, labelRows, planUpgrade, type UpgradePlan } from '@/main/repos/upgrade/plan'
import type { ReadyEntry } from '@/types/actions'
import type { LabelMigrationPlan, LabelMigrationTally } from '@/types/label-migration'
import type { UpgradeChange, UpgradePlanReply, UpgradeResult } from '@/types/upgrade'
import { isUpgradeAuditEntry, type UpgradeAuditEntry } from '@/types/writes'
import { isSafeRef } from '@/utils/adoption'
import type { PortVersion, RepoId } from '@/utils/repos'

type UpgradeContext = Pick<AppContext, 'repos' | 'git' | 'fs' | 'githubHttp' | 'ghWrite' | 'clock' | 'info' | 'paths' | 'shell' | 'tracker' | 'operatorLogin'>

const UPGRADE_PATHS = [CONFIG_PATH, SETTINGS_PATH, ARTIFACTS_WORKFLOW_PATH, APPROVAL_CHECK_PATH, ...RETIRED_SCRIPTS, CLAUDE_MD_PATH]

type Base = Extract<AdoptBaseRead, { ok: true }>
type Planned = Extract<UpgradePlan, { ok: true }>

interface Prepared {
  readonly entry: ReadyEntry
  readonly base: Base
  readonly plan: Planned
  readonly from: PortVersion
  readonly to: PortVersion
  readonly required: boolean
  readonly labelPlan: LabelMigrationPlan | null
  readonly notes: readonly string[]
}

/** `refused` writes nothing and is the operator's to fix; `unreadable` is a read that failed, so nothing was decided. */
type Failure = { readonly ok: false; readonly kind: 'refused' | 'unreadable'; readonly message: string }

const refused = (message: string): Failure => ({ ok: false, kind: 'refused', message })

const unreadable = (message: string): Failure => ({ ok: false, kind: 'unreadable', message })

function versionOf(text: string | null): PortVersion {
  try {
    return probePortVersion(text === null ? null : JSON.parse(text))
  } catch {
    return probePortVersion(null)
  }
}

async function entryOf(ctx: UpgradeContext, repoId: RepoId): Promise<{ readonly ok: true; readonly entry: ReadyEntry; readonly required: boolean } | Failure> {
  const list = await ctx.repos.list()
  if (!list.ok) return refused(`port couldn't list repositories: ${list.message}`)
  const entry = list.repositories.find((repository) => repository.id === repoId)
  if (entry === undefined) return refused(`no repository is registered with id '${repoId}'.`)
  if (!('config' in entry)) return refused(entry.problem.kind === 'not-port-managed' ? "port doesn't manage this repository yet. Adopt it instead." : `port can't upgrade this repository: ${entry.problem.kind}.`)

  const state = entry.compatibility?.state
  if (state === undefined) return refused("port can't read this repository's config version.")
  if (state === 'ready') return refused(`This repository's config is already at port ${entry.compatibility?.repoVersion ?? ''}.`)
  if (state === 'update-port') return refused(`This repository's config is newer than port ${entry.compatibility?.appVersion ?? ''}. Update port instead.`)
  return { ok: true, entry, required: state === 'upgrade-required' }
}

/** Reads the integration head and builds the plan. Every failure here writes nothing. */
async function prepare(ctx: UpgradeContext, repoId: RepoId): Promise<{ readonly ok: true; readonly prepared: Prepared } | Failure> {
  const found = await entryOf(ctx, repoId)
  if (!found.ok) return found
  const { entry, required } = found
  const { integration } = entry.config.branches
  if (!isSafeRef(integration)) return refused(`\`${integration}\` isn't a branch name port will use.`)

  const base = await readAdoptBase(ctx, { repo: { owner: entry.config.owner, name: entry.config.name }, integration, paths: UPGRADE_PATHS, branch: UPGRADE_BRANCH })
  if (!base.ok) return unreadable(`Couldn't read \`${integration}\`: ${base.message}.`)

  const to = codeConfigVersion(ctx.info().app, MIGRATIONS)
  const from = versionOf(base.texts[CONFIG_PATH] ?? null)
  if (compareVersions(from, to) >= 0) return refused(`\`${integration}\` already has port ${from}. Fetch, and port will pick it up.`)

  const tracker = entry.config.tracker === 'linear' ? 'linear' : 'github'
  const plan = planUpgrade({
    texts: base.texts,
    facts: { integration, production: entry.config.branches.production, approvalGate: entry.config.modules.approvalGate, tracker, appVersion: ctx.info().app, releaseRepo: __PORT_RELEASE_REPO__ },
    from,
    to,
  })
  if (!plan.ok) return refused(plan.reason)

  if (!plan.labels) return { ok: true, prepared: { entry, base, plan, from, to, required, labelPlan: null, notes: [] } }
  if (tracker === 'linear') return { ok: true, prepared: { entry, base, plan, from, to, required, labelPlan: null, notes: ['Label migration runs on GitHub repositories only.'] } }
  const labels = await labelMigrationPlan(ctx, entry, plan.sources)
  if (!labels.ok) return unreadable(labels.message)
  return { ok: true, prepared: { entry, base, plan, from, to, required, labelPlan: labels.plan, notes: [] } }
}

export async function upgradePlan(ctx: UpgradeContext, input: { readonly repoId: RepoId }): Promise<UpgradePlanReply> {
  const result = await prepare(ctx, input.repoId)
  if (!result.ok) return { ok: false, kind: result.kind, message: result.message }
  const { plan, labelPlan, base, notes } = result.prepared
  const labels = labelPlan === null ? { changes: [], notes: [] } : labelRows(labelPlan)
  const files = plan.files.map((file): UpgradeChange => ({ target: 'file', badge: file.change, name: file.path, reason: file.reason }))
  return {
    ok: true,
    plan: {
      from: result.prepared.from,
      to: result.prepared.to,
      required: result.prepared.required,
      migrations: plan.migrations.map(({ version, kind, summary }) => ({ version, kind, summary })),
      changes: [...labels.changes, ...files],
      notes: [...labels.notes, ...notes],
      openPr: base.openPr,
    },
  }
}

interface Attempt {
  ticket: number | null
  number: number | null
  readonly calls: string[][]
}

/** Labels first, then the pull request unless one is already open. */
async function write(ctx: UpgradeContext, prepared: Prepared, attempt: Attempt): Promise<UpgradeResult> {
  const { entry, base, plan, to, labelPlan } = prepared
  let tally: LabelMigrationTally | null = null
  if (labelPlan !== null) {
    const migrated = await runLabelMigration(ctx, entry, plan.sources)
    tally = migrated.applied
    if (!migrated.ok) return { kind: 'failed', step: 'labels', message: migrated.message, labels: tally }
  }

  if (base.openPr !== null) {
    attempt.number = base.openPr.number
    return { kind: 'already-proposed', ...base.openPr, labels: tally }
  }
  const reasons = plan.files.map((file) => file.reason)
  const ticket = await configTicket(ctx, {
    target: { repo: { owner: entry.config.owner, name: entry.config.name }, repoId: entry.id, repoRoot: entry.path, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp },
    prefix: entry.config.ticketPrefix,
    title: `Upgrade port config to ${to}`,
    body: `${reasons.map((reason) => `- ${reason}`).join('\n')}\n`,
    previous: isUpgradeAuditEntry,
    match: (earlier) => earlier.to === to && earlier.repoId === entry.id,
  })
  if (!ticket.ok) return { kind: 'failed', step: 'ticket', message: ticket.message, labels: tally }
  attempt.ticket = ticket.number
  const checked = await runConfigChecks(ctx, {
    root: entry.path,
    integration: entry.config.branches.integration,
    headOid: base.head.oid,
    configText: plan.files.find((file) => file.path === CONFIG_PATH)?.content ?? base.texts[CONFIG_PATH] ?? '',
    files: plan.files,
  })
  const proposed = await proposeUpgrade(
    ctx,
    { repo: entry.config.repo, repoId: entry.id, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp },
    { head: base.head, files: checked.files, reasons, labels: tally, integration: entry.config.branches.integration, to, checks: checked.report, ticket: ticket.key },
    attempt.calls,
  )
  if (!proposed.ok) return { kind: 'failed', step: proposed.step, message: proposed.message, labels: tally }
  attempt.number = proposed.number
  return { kind: 'proposed', number: proposed.number, url: proposed.url, labels: tally }
}

export async function upgradeRepository(ctx: UpgradeContext, input: { readonly repoId: RepoId }): Promise<UpgradeResult> {
  const result = await prepare(ctx, input.repoId)
  if (!result.ok) return result.kind === 'refused' ? { kind: 'refused', reason: result.message } : { kind: 'failed', step: 'read', message: result.message, labels: null }

  const { prepared } = result
  const attempt: Attempt = { ticket: null, number: null, calls: [] }
  const outcome = await write(ctx, prepared, attempt)
  const audit: UpgradeAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: prepared.entry.config.repo,
    repoId: prepared.entry.id,
    action: 'repo-upgrade',
    from: prepared.from,
    to: prepared.to,
    ticket: attempt.ticket,
    number: attempt.number,
    call: attempt.calls.at(-1) ?? null,
    result: outcome.kind === 'failed' ? 'failed' : 'applied',
    failure: outcome.kind === 'failed' ? outcome.message : null,
  }
  await appendAudit(ctx.paths.userData, audit)
  return outcome
}
