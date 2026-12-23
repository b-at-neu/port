// `'release:status'`, `'release:issues'` and `'release:run'`'s composition. Every run reads the phase again here and trusts nothing the renderer says beyond the version and the notes.
import type { AppContext } from '@/main/app/context'
import type { BumpOutcome, ReleaseIssuesRequest, ReleaseRunRequest, ReleaseConfig, ReleaseIssuesResponse, ReleaseRead, ReleaseRunResult, ReleaseStatus, ReleaseStatusResponse, ReleaseWriteContext, ReleaseWriteResult } from '@/types/release'
import { fetchReleaseStatus } from '@/main/github/release'
import { planBump } from '@/main/features/release/bump'
import { runPrePublishChecks } from '@/main/features/release/prepublish'
import { describePrePublishFailure } from '@/utils/release/prepublish'
import type { GitHubRepoRef } from '@/types/github'
import { fetchReleaseIssues } from '@/main/github/release-issues'
import { readAtDefaultRef } from '@/main/repos/config/harness'
import { readyEntryOf } from '@/main/pipeline/context'
import { readReleaseConfig } from '@/main/features/release/config'
import { createBumpBranch, openBumpPr, openReleasePr, publishRelease } from '@/main/github/writes/release'
import { renderReleaseBody } from '@/utils/release/changelog'
import { bumpBranchName, releaseTag } from '@/utils/release/format'
import { normalizeVersion } from '@/utils/release/version'
import type { ReadyEntry } from '@/types/actions'
import type { RepoId } from '@/utils/repos'

type ReleaseContext = Pick<AppContext, 'repos' | 'git' | 'githubHttp' | 'ghWrite' | 'run' | 'fs' | 'clock' | 'paths' | 'operatorLogin'>

const unlistable = (subject: string) => (message: string) => `${subject} could not list repositories: ${message}`

type Resolved = { readonly read: ReleaseRead; readonly config: ReleaseConfig } | { readonly read: Extract<ReleaseRead, { ok: false }>; readonly config: null }

// Fails closed: an unreadable config yields a failed read, so no action is offered.
async function readState(ctx: ReleaseContext, entry: ReadyEntry): Promise<Resolved> {
  const config = await readReleaseConfig((path) => readAtDefaultRef(ctx, entry.path, path))
  if (!config.ok) return { read: { ok: false, message: config.message, readAt: ctx.clock.now().toISOString() }, config: null }
  const read = await fetchReleaseStatus(ctx, {
    repo: { owner: entry.config.owner, name: entry.config.name },
    integration: entry.config.branches.integration,
    production: entry.config.branches.production,
    moduleEnabled: entry.config.modules.release,
    config: config.config,
  })
  return { read, config: config.config }
}

export async function releaseStatusOf(ctx: ReleaseContext, input: { readonly repoId: RepoId }): Promise<ReleaseStatusResponse> {
  const entry = await readyEntryOf(ctx, "'release:status'", input.repoId, unlistable("'release:status'"))
  const { read, config } = await readState(ctx, entry)
  if (!read.ok) return read
  const { status } = read
  if (config === null || status.phase.kind !== 'ready-to-publish') return { ok: true, status }
  const commit = status.phase.tagged ?? status.productionHead
  if (commit === null) return { ok: true, status }
  const prePublish = await runPrePublishChecks(ctx, { repo: repoOf(entry), commit, version: status.phase.version, config })
  return { ok: true, status: { ...status, prePublish } }
}

function repoOf(entry: ReadyEntry): GitHubRepoRef {
  return { owner: entry.config.owner, name: entry.config.name }
}

export async function releaseIssuesOf(ctx: ReleaseContext, input: ReleaseIssuesRequest): Promise<ReleaseIssuesResponse> {
  const entry = await readyEntryOf(ctx, "'release:issues'", input.repoId, unlistable("'release:issues'"))
  return fetchReleaseIssues(ctx, { repo: { owner: entry.config.owner, name: entry.config.name }, tag: input.tag, previousTag: input.previousTag })
}

function refused(reason: Extract<ReleaseRunResult, { kind: 'refused' }>['reason'], message: string): ReleaseRunResult {
  return { kind: 'refused', reason, message }
}

const UNSUPPORTED_PHASES: ReadonlySet<string> = new Set(['off', 'single-branch', 'misconfigured'])

function stateChanged(status: ReleaseStatus): ReleaseRunResult {
  if (UNSUPPORTED_PHASES.has(status.phase.kind)) return refused('unsupported', "This repository's release can't be cut from the app.")
  return refused('state-changed', 'The release moved on while this screen was open. Refresh and look again.')
}

function lastLine(text: string): string {
  return text.trim().split(/\r?\n/).pop() ?? ''
}

interface RunContext {
  readonly platform: ReleaseContext
  readonly entry: ReadyEntry
  readonly config: ReleaseConfig
  readonly status: ReleaseStatus
  readonly integrationHead: Extract<ReleaseRead, { ok: true }>['integrationHead']
  readonly viewer: string | null
  readonly write: ReleaseWriteContext
}

function failed(step: 'bump' | 'bump-pr' | 'release-pr' | 'publish', result: ReleaseWriteResult): ReleaseRunResult | null {
  return result.ok ? null : { kind: 'failed', step, stderr: result.stderr }
}

async function runOpen(ctx: RunContext, version: string): Promise<ReleaseRunResult> {
  const { status, config } = ctx
  const phase = status.phase
  const production = status.production
  if (phase.kind !== 'idle' && phase.kind !== 'bumped' && phase.kind !== 'waiting-bump') return stateChanged(status)
  if (phase.kind === 'idle' && status.releases.some((release) => release.tagName === releaseTag(version))) return refused('tag-exists', `v${version} is already released.`)
  if (phase.kind !== 'idle' && phase.version !== version) return refused('state-changed', `This release is already v${phase.version}.`)
  if (production === null) return stateChanged(status)

  const integration = status.integration
  let outcome: BumpOutcome | null = null
  const needsBump = config.versionSource === 'package' && (phase.kind === 'idle' || (phase.kind === 'waiting-bump' && phase.bumpPr === null))
  if (needsBump) {
    if (ctx.integrationHead === null) return refused('state-changed', `${integration} has no head to bump from.`)
    const plan = await planBump(ctx.platform, { repo: repoOf(ctx.entry), root: ctx.entry.path, integration, head: ctx.integrationHead.oid, version, config })
    if (plan.kind === 'refused' || plan.kind === 'failed') return plan
    outcome = plan.kind === 'push' ? plan.outcome : plan.kind === 'reuse' ? 'reused' : 'skipped'
    if (plan.kind === 'push') {
      const pushed = await createBumpBranch(ctx.platform, ctx.write, { head: ctx.integrationHead, files: plan.files, integration, replace: plan.replace })
      if (!pushed.ok && 'race' in pushed) return refused('state-changed', `${bumpBranchName(version)} changed on origin while this screen was open. Refresh and look again.`)
      const bump = failed('bump', pushed)
      if (bump !== null) return bump
    }
    if (plan.kind !== 'skipped') {
      const bumpPr = failed('bump-pr', await openBumpPr(ctx.platform, ctx.write, { integration }))
      if (bumpPr !== null) return bumpPr
    }
  }

  const needsReleasePr = phase.kind !== 'waiting-bump' || phase.releasePr === null
  if (needsReleasePr) {
    const releasePr = failed('release-pr', await openReleasePr(ctx.platform, ctx.write, { production, integration, body: renderReleaseBody(version, status.entries), assignee: ctx.viewer }))
    if (releasePr !== null) return releasePr
  }
  return { kind: 'opened', bump: outcome }
}

async function runPublish(ctx: RunContext, version: string, notes: string): Promise<ReleaseRunResult> {
  const { status } = ctx
  if (status.phase.kind !== 'ready-to-publish' || status.phase.version !== version) return stateChanged(status)
  if (status.releases.some((release) => release.tagName === releaseTag(version))) return refused('tag-exists', `v${version} is already released.`)
  // An existing tag is published as it is; a tag is only ever made at the production head.
  const target = status.phase.tagged === null ? status.productionHead : null
  if (status.phase.tagged === null && target === null) return refused('state-changed', `${status.production ?? 'The production branch'} has no head to tag.`)

  const commit = status.phase.tagged ?? target
  if (commit !== null) {
    const report = await runPrePublishChecks(ctx.platform, { repo: repoOf(ctx.entry), commit, version, config: ctx.config })
    if (report.kind === 'failed') {
      const reasons = report.failures.map((failure) => describePrePublishFailure(failure, version)).join(' ')
      return refused('checks-failed', `v${version} can't be published: ${reasons} Fix it on ${status.production ?? 'the production branch'}, then publish again.`)
    }
  }

  const published = await publishRelease(ctx.platform, ctx.write, { target, notes })
  if (!published.ok) return { kind: 'failed', step: 'publish', stderr: published.stderr }
  return { kind: 'published', url: lastLine(published.stdout) }
}

export async function releaseRunOf(ctx: ReleaseContext, input: ReleaseRunRequest): Promise<ReleaseRunResult> {
  const { repoId } = input
  const version = normalizeVersion(input.version)
  if (version === null) return refused('invalid-version', 'Use X.Y.Z, optionally with a prerelease like 1.5.0-beta.1.')

  const entry = await readyEntryOf(ctx, "'release:run'", repoId, unlistable("'release:run'"))
  const { read, config } = await readState(ctx, entry)
  if (!read.ok || config === null) return refused('state-changed', `Couldn't read the release state: ${read.ok ? 'no config' : read.message}`)

  const run: RunContext = {
    platform: ctx,
    entry,
    config,
    status: read.status,
    integrationHead: read.integrationHead,
    viewer: read.viewer,
    write: { repo: entry.config.repo, repoId, version, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp, root: entry.path, git: (args, options) => ctx.run('git', args, options) },
  }
  return input.step === 'open' ? runOpen(run, version) : runPublish(run, version, input.notes)
}
