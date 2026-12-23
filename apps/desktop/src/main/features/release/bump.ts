// Decides what the bump does about `bump/v<version>`: make it, keep a leftover that already carries the version, replace a stale one, or skip it because the integration branch already carries the version.
import type { AppContext } from '@/main/app/context'
import { runVersionCommand } from '@/main/features/release/version-command'
import { readFileAtRef } from '@/main/github/release'
import type { BumpOutcome, ReleaseConfig, ReleaseRunResult, VersionFileWrite } from '@/types/release'
import { bumpBranchName } from '@/utils/release/format'
import { withMarketplaceRef } from '@/utils/release/marketplace'
import { MARKETPLACE_PATH } from '@/utils/release/prepublish'
import { readVersionIn, writeVersionIn } from '@/utils/release/version-file'
import type { GitHubRepoRef } from '@/types/github'

type BumpContext = Pick<AppContext, 'githubHttp' | 'clock' | 'run' | 'fs' | 'paths' | 'operatorLogin'>

type Problem = Extract<ReleaseRunResult, { kind: 'refused' | 'failed' }>

export type BumpPlan =
  | { readonly kind: 'push'; readonly files: readonly VersionFileWrite[]; readonly replace: string | null; readonly outcome: Extract<BumpOutcome, 'created' | 'recreated'> }
  | { readonly kind: 'reuse' }
  | { readonly kind: 'skipped' }
  | Problem

export interface BumpParams {
  readonly repo: GitHubRepoRef
  readonly root: string
  readonly integration: string
  readonly head: string
  readonly version: string
  readonly config: ReleaseConfig
}

function refused(message: string): Problem {
  return { kind: 'refused', reason: 'unsupported', message }
}

// An absent marketplace or one with no tag-pinned entry adds no write (fails open); invalid JSON fails the bump (fails closed).
async function marketplaceWrite(ctx: BumpContext, params: BumpParams): Promise<readonly VersionFileWrite[] | Problem> {
  const marketplace = await readFileAtRef(ctx, { repo: params.repo, path: MARKETPLACE_PATH, ref: params.head })
  if (!marketplace.ok) return marketplace.missing ? [] : refused(`Couldn't read ${MARKETPLACE_PATH}: ${marketplace.message}`)
  const content = withMarketplaceRef(marketplace.text, params.version)
  if (content === null) return refused(`${MARKETPLACE_PATH} isn't valid JSON, so the app can't bump it.`)
  return content === undefined ? [] : [{ path: MARKETPLACE_PATH, content }]
}

async function formatWrites(ctx: BumpContext, params: BumpParams): Promise<readonly VersionFileWrite[] | Problem> {
  const files: VersionFileWrite[] = []
  for (const path of params.config.versionFiles) {
    const read = await readFileAtRef(ctx, { repo: params.repo, path, ref: params.head })
    if (!read.ok) return refused(`Couldn't read ${path}: ${read.message}`)
    const content = writeVersionIn(path, read.text, params.version)
    if (content === null) return refused(`${path} isn't a version file port can edit (JSON, Cargo.toml, pyproject.toml or VERSION), or it has no version to set. Set release.versionCommand to bump it.`)
    files.push({ path, content })
  }
  return files
}

async function commandWrites(ctx: BumpContext, params: BumpParams, command: string): Promise<readonly VersionFileWrite[] | Problem> {
  const ran = await runVersionCommand(ctx, { root: params.root, integration: params.integration, integrationOid: params.head, command, version: params.version, versionFiles: params.config.versionFiles })
  if (ran.kind === 'refused') return refused(ran.message)
  if (ran.kind === 'failed') return { kind: 'failed', step: 'version', stderr: ran.stderr }
  return ran.files
}

// A file that differs from the integration head, or one the head does not have.
async function changedFiles(ctx: BumpContext, params: BumpParams, files: readonly VersionFileWrite[]): Promise<readonly VersionFileWrite[] | Problem> {
  const changed: VersionFileWrite[] = []
  for (const file of files) {
    const current = await readFileAtRef(ctx, { repo: params.repo, path: file.path, ref: params.head })
    if (!current.ok && !current.missing) return refused(`Couldn't read ${file.path}: ${current.message}`)
    if (!current.ok || current.text !== file.content) changed.push(file)
  }
  return changed
}

async function remoteTip(ctx: BumpContext, params: BumpParams): Promise<string | null | Problem> {
  const listed = await ctx.run('git', ['ls-remote', '--heads', 'origin', `refs/heads/${bumpBranchName(params.version)}`], { cwd: params.root })
  if (!listed.ok) return { kind: 'failed', step: 'bump', stderr: 'stderr' in listed && listed.stderr.trim() !== '' ? listed.stderr.trim() : `git ls-remote ${listed.kind}` }
  const tip = listed.stdout.trim().split(/\s+/)[0] ?? ''
  return tip === '' ? null : tip
}

async function carriesVersion(ctx: BumpContext, params: BumpParams, ref: string): Promise<boolean> {
  for (const path of params.config.versionFiles) {
    const read = await readFileAtRef(ctx, { repo: params.repo, path, ref })
    if (!read.ok || readVersionIn(path, read.text) !== params.version) return false
  }
  return true
}

function isProblem(value: unknown): value is Problem {
  return typeof value === 'object' && value !== null && 'kind' in value
}

export async function planBump(ctx: BumpContext, params: BumpParams): Promise<BumpPlan> {
  const { config } = params
  const written = config.versionCommand === null ? await formatWrites(ctx, params) : await commandWrites(ctx, params, config.versionCommand)
  if (isProblem(written)) return written
  const marketplace = await marketplaceWrite(ctx, params)
  if (isProblem(marketplace)) return marketplace

  const changed = await changedFiles(ctx, params, [...written, ...marketplace])
  if (isProblem(changed)) return changed
  if (changed.length === 0) {
    const first = written[0]
    if (first !== undefined && readVersionIn(first.path, first.content) === params.version) return { kind: 'skipped' }
    return refused('release.versionCommand ran but changed none of release.versionFiles. Check it writes the version into them.')
  }

  const tip = await remoteTip(ctx, params)
  if (isProblem(tip)) return tip
  if (tip === null) return { kind: 'push', files: [...written, ...marketplace], replace: null, outcome: 'created' }
  if (await carriesVersion(ctx, params, tip)) return { kind: 'reuse' }
  return { kind: 'push', files: [...written, ...marketplace], replace: tip, outcome: 'recreated' }
}
