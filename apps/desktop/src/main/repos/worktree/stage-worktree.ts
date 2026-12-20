// Creates and releases the worktrees stage sessions run in, always from a fresh fetch of origin and never from the main checkout's HEAD.
import type { CommandResult, GitRunner } from '@/types/platform'
import type { CreateStageWorktreeParams, CreateStageWorktreeResult, DiscardWorktreeOutcome, ReleaseBranchOutcome } from '@/types/workspace'
import type { Platform } from '@/main/platform'
import { pathOps as ops } from '@/main/platform/paths'
import { defaultRandom, ensureIgnored, hex6 } from '@/main/repos/worktree/worktree'
import { keyToken, ticketKey } from '@/utils/tickets/key'

const SLUG_LIMIT = 40
const SWEEP_MARKER = 'port.sessionBranchSweep'

function reasonOf(result: Exclude<CommandResult, { readonly ok: true }>): string {
  return 'stderr' in result && result.stderr.trim() !== '' ? result.stderr.trim() : result.kind
}

export function branchSlug(title: string): string {
  const dashed = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (dashed.length <= SLUG_LIMIT) return dashed === '' ? 'work' : dashed
  const head = dashed.slice(0, SLUG_LIMIT)
  const lastDash = head.lastIndexOf('-')
  const cut = dashed.charAt(SLUG_LIMIT) === '-' || lastDash <= 0 ? head : head.slice(0, lastDash)
  return cut.replace(/-+$/, '')
}

interface StartPlan {
  readonly branch: string | null
  readonly start: string
  readonly baseLabel: string
}

type PlanResult = { readonly ok: true; readonly plan: StartPlan } | { readonly ok: false; readonly message: string }

const failed = (message: string): { readonly ok: false; readonly message: string } => ({ ok: false, message })

/** The branch- and folder-safe token of the ticket a stage works on: a pull request for review and revise, an issue otherwise. */
function tokenOf(params: Pick<CreateStageWorktreeParams, 'ticketPrefix' | 'agent' | 'number'>): string {
  return keyToken(params.ticketPrefix, params.agent === 'review' || params.agent === 'revise' ? 'pull-request' : 'issue', params.number)
}

async function remoteBranchesFor(git: GitRunner, root: string, token: string): Promise<readonly string[] | null> {
  const listed = await git(['ls-remote', '--heads', 'origin', `refs/heads/${token}-*`], root)
  if (!listed.ok) return null
  const names: string[] = []
  for (const line of listed.stdout.split('\n')) {
    const ref = line.split('\t')[1]?.trim()
    if (ref !== undefined && ref.startsWith('refs/heads/')) names.push(ref.slice('refs/heads/'.length))
  }
  return names
}

async function planStart(git: GitRunner, params: CreateStageWorktreeParams): Promise<PlanResult> {
  const { root, agent, number, integration, target } = params
  const remote = (name: string): string => `refs/remotes/origin/${name}`

  if (agent === 'plan') return { ok: true, plan: { branch: null, start: remote(integration), baseLabel: `origin/${integration}` } }

  if (agent === 'review' || agent === 'revise') {
    if (target.kind !== 'pr' || target.headRefName === null) return failed(`PR #${String(number)} has no head branch to check out.`)
    const head = target.headRefName
    return { ok: true, plan: { branch: agent === 'revise' ? head : null, start: remote(head), baseLabel: agent === 'revise' ? head : `origin/${head}` } }
  }

  const token = tokenOf(params)
  const matches = await remoteBranchesFor(git, root, token)
  if (matches === null) return failed(`Couldn't list the remote branches for ${ticketKey(params.ticketPrefix, number)}. Check the network and the remote, then retry.`)
  if (matches.length === 1 && matches[0] !== undefined) return { ok: true, plan: { branch: matches[0], start: remote(matches[0]), baseLabel: matches[0] } }

  const title = target.kind === 'issue' ? target.title : ''
  const name = `${token}-${branchSlug(title)}`
  const valid = await git(['check-ref-format', '--branch', name], root)
  if (!valid.ok) return failed(`"${name}" is not a valid branch name.`)
  const start = matches.includes(name) ? remote(name) : remote(params.stackBase ?? integration)
  return { ok: true, plan: { branch: name, start, baseLabel: name } }
}

type BranchCheck = { readonly ok: true; readonly exists: boolean; readonly reclaimed: string | null } | { readonly ok: false; readonly message: string; readonly leftover?: true; readonly discardable?: string }

type PublishedCheck = { readonly ok: true } | { readonly ok: false; readonly message: string; readonly discardable?: string }

function isStageFolder(root: string, path: string, token: string): boolean {
  if (!ops.samePath(ops.dirname(path), ops.join(root, '.claude', 'worktrees'))) return false
  return new RegExp(`^(plan|impl|review|revise)-${token}(-[0-9a-f]{6})?$`).test(ops.basename(path))
}

/** A folder name narrows the candidates for ownership; it is not proof, so the clean and published checks still gate the removal. */
function isOwnStageWorktree(root: string, token: string, path: string): boolean {
  return isStageFolder(root, path, token)
}

/** Whether `path` is shaped like a stage worktree of any ticket: directly under `.claude/worktrees`, named `<agent>-<token>[-<hex6>]`. */
export function isStageWorktree(root: string, path: string): boolean {
  return isStageFolder(root, path, '(?:[A-Za-z0-9]+-)?[0-9]+')
}

async function checkPublished(git: GitRunner, root: string, branch: string, tip: string, path: string): Promise<PublishedCheck> {
  const unpublished = failed(`Branch ${branch} is checked out in ${path} with commits that aren't on origin. Push the branch, then retry.`)
  const couldNotCheck = (reason: string): PublishedCheck => failed(`Couldn't check the leftover worktree at ${path}: ${reason}. Retry, or remove it with: git worktree remove "${path}"`)

  const base = await git(['config', '--get', `branch.${branch}.portBase`], root)
  if (base.ok && base.stdout.trim() === tip) return { ok: true }
  if (!base.ok && !(base.kind === 'nonzero' && base.code === 1)) return couldNotCheck(reasonOf(base))

  const remoteRef = `refs/remotes/origin/${branch}`
  const published = await git(['merge-base', '--is-ancestor', tip, remoteRef], root)
  if (published.ok) return { ok: true }
  if (published.kind === 'nonzero' && published.code === 1) return unpublished

  const present = await git(['rev-parse', '--verify', '--quiet', remoteRef], root)
  if (!present.ok && present.kind === 'nonzero' && present.code === 1) return unpublished
  return couldNotCheck(reasonOf(published))
}

/** The paths `git status` reports in a worktree, or `null` when the read fails — callers treat `null` as "not safe to force". */
export async function dirtyPaths(git: GitRunner, root: string): Promise<readonly string[] | null> {
  const status = await git(['status', '--porcelain', '--untracked-files=all'], root)
  if (!status.ok) return null
  return status.stdout.split('\n').filter((line) => line.trim() !== '').map((line) => line.slice(3).replace(/^"|"$/g, ''))
}

/** Removes a leftover worktree holding `branch` only when it is port's own, not live, clean and fully published; any doubt refuses. */
async function reclaimWorktree(ctx: Pick<Platform, 'git' | 'fs'>, params: CreateStageWorktreeParams, branch: string, tip: string, path: string): Promise<PublishedCheck> {
  const { git } = ctx
  const { root, liveWorktrees } = params
  const prefix = `Branch ${branch} is checked out in ${path}`

  if (!isOwnStageWorktree(root, tokenOf(params), path)) return failed(`${prefix}, which port didn't create. Finish or remove that worktree, then retry.`)
  for (const live of liveWorktrees) {
    if (ops.samePath(live, path)) return failed(`${prefix}, where a stage session is still open. Stop that session, then retry.`)
  }

  const present = await ctx.fs.exists(path)
  if (present) {
    const status = await git(['status', '--porcelain', '--untracked-files=all'], path)
    if (!status.ok) return failed(`Couldn't check the leftover worktree at ${path}: ${reasonOf(status)}. Retry, or remove it with: git worktree remove "${path}"`)
    if (status.stdout.trim() !== '') return { ok: false, message: `${prefix}, which has uncommitted changes from an earlier run. Discard the worktree from Needs you or Settings → Worktrees, and the stage starts on its next turn.`, discardable: path }
  }

  const published = await checkPublished(git, root, branch, tip, path)
  if (!published.ok) return published

  const removed = present ? await git(['worktree', 'remove', path], root) : await git(['worktree', 'prune'], root)
  if (!removed.ok) return failed(`Couldn't remove the leftover worktree at ${path}: ${reasonOf(removed)}.`)
  return { ok: true }
}

interface DiscardLeftoverParams {
  readonly root: string
  readonly path: string
  readonly liveWorktrees: ReadonlySet<string>
}

/** Force-removes a stage worktree and its uncommitted changes; a foreign or live one is refused. The branch is never touched, so committed work survives. */
export async function discardLeftoverWorktree(ctx: Pick<Platform, 'git' | 'fs'>, params: DiscardLeftoverParams): Promise<DiscardWorktreeOutcome> {
  const { root, path, liveWorktrees } = params
  if (!isStageWorktree(root, path)) return { kind: 'foreign' }
  for (const live of liveWorktrees) {
    if (ops.samePath(live, path)) return { kind: 'live' }
  }
  const present = await ctx.fs.exists(path)
  const removed = present ? await ctx.git(['worktree', 'remove', '--force', path], root) : await ctx.git(['worktree', 'prune'], root)
  if (!removed.ok) return { kind: 'failed', message: reasonOf(removed).split('\n')[0] ?? reasonOf(removed) }
  return { kind: 'removed' }
}

async function checkLocalBranch(ctx: Pick<Platform, 'git' | 'fs'>, params: CreateStageWorktreeParams, branch: string, start: string): Promise<BranchCheck> {
  const { git } = ctx
  const { root } = params
  const listed = await git(['for-each-ref', '--format=%(refname)\t%(objectname)\t%(worktreepath)', `refs/heads/${branch}`], root)
  if (!listed.ok) return failed(`git for-each-ref failed: ${reasonOf(listed)}`)
  const row = listed.stdout.split('\n').map((line) => line.split('\t')).find((cols) => cols[0] === `refs/heads/${branch}`)
  if (row === undefined) return { ok: true, exists: false, reclaimed: null }

  const tip = (row[1] ?? '').trim()
  const checkedOutAt = (row[2] ?? '').trim()
  let reclaimed: string | null = null
  if (checkedOutAt !== '') {
    const outcome = await reclaimWorktree(ctx, params, branch, tip, checkedOutAt)
    if (!outcome.ok) return { ...outcome, leftover: true }
    reclaimed = checkedOutAt
  }

  const ancestry = await git(['merge-base', '--is-ancestor', tip, start], root)
  if (ancestry.ok) return { ok: true, exists: true, reclaimed }
  if (ancestry.kind === 'nonzero' && ancestry.code === 1) return failed(`Local branch ${branch} has commits that aren't on origin. Push or delete it, then retry.`)
  return failed(`git merge-base failed: ${reasonOf(ancestry)}`)
}

export async function createStageWorktree(ctx: Pick<Platform, 'git' | 'fs'>, params: CreateStageWorktreeParams): Promise<CreateStageWorktreeResult> {
  const { git } = ctx
  const { root } = params
  const random = params.random ?? defaultRandom

  const fetched = await git(['fetch', 'origin'], root)
  if (!fetched.ok) return failed(`Couldn't fetch origin: ${reasonOf(fetched)}. Check the network and the remote, then retry.`)

  const planned = await planStart(git, params)
  if (!planned.ok) return planned
  const { branch, start, baseLabel } = planned.plan

  const resolved = await git(['rev-parse', '--verify', `${start}^{commit}`], root)
  if (!resolved.ok) return failed(`Couldn't resolve ${start}: ${reasonOf(resolved)}`)
  const baseSha = resolved.stdout.trim()

  let local: BranchCheck = { ok: true, exists: false, reclaimed: null }
  if (branch !== null) {
    local = await checkLocalBranch(ctx, params, branch, start)
    if (!local.ok) return local
  }

  const base = `${params.agent}-${tokenOf(params)}`
  const folder = (await ctx.fs.exists(ops.join(root, '.claude', 'worktrees', base))) ? `${base}-${hex6(random)}` : base
  const path = ops.join(root, '.claude', 'worktrees', folder)

  const addArgs = branch === null ? ['worktree', 'add', '--detach', path, baseSha] : ['worktree', 'add', local.exists ? '-B' : '-b', branch, path, baseSha]
  const added = await git(addArgs, root)
  if (!added.ok) return failed(`git worktree add failed: ${reasonOf(added)}`)

  const undo = (): Promise<void> => discardNewWorktree(git, root, path, local.exists ? null : branch)

  const ignored = await ensureIgnored(ctx, root, `.claude/worktrees/${folder}`)
  if (!ignored.ok) {
    await undo()
    return failed(ignored.message)
  }

  if (branch !== null) {
    const configured = await git(['config', `branch.${branch}.portBase`, baseSha], root)
    if (!configured.ok) {
      await undo()
      return failed(`could not record portBase: ${reasonOf(configured)}`)
    }
  }

  return { ok: true, path, branch, baseSha, baseLabel, reclaimed: local.reclaimed }
}

async function discardNewWorktree(git: GitRunner, root: string, path: string, createdBranch: string | null): Promise<void> {
  await git(['worktree', 'remove', '--force', path], root)
  if (createdBranch !== null) await git(['branch', '-D', createdBranch], root)
}

interface ReleaseStageBranchParams {
  readonly root: string
  readonly branch: string
  readonly baseSha: string
}

/** Deletes the branch only when nothing on it is unpublished; any doubt keeps it. */
export async function releaseStageBranch(ctx: Pick<Platform, 'git'>, params: ReleaseStageBranchParams): Promise<ReleaseBranchOutcome> {
  const { git } = ctx
  const { root, branch, baseSha } = params
  const tip = await git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], root)
  if (!tip.ok) return tip.kind === 'nonzero' && tip.code === 1 ? 'deleted' : 'kept'

  if (tip.stdout.trim() !== baseSha) {
    const published = await git(['merge-base', '--is-ancestor', tip.stdout.trim(), `refs/remotes/origin/${branch}`], root)
    if (!published.ok) return 'kept'
  }

  const deleted = await git(['branch', '-D', branch], root)
  return deleted.ok ? 'deleted' : 'kept'
}

interface SweepResult {
  readonly done: boolean
  readonly deleted: readonly string[]
}

async function sweepOne(git: GitRunner, root: string, branch: string, tip: string): Promise<'deleted' | 'kept' | 'error'> {
  const base = await git(['config', '--get', `branch.${branch}.portBase`], root)
  if (!base.ok && !(base.kind === 'nonzero' && base.code === 1)) return 'error'

  let removable = base.ok && base.stdout.trim() === tip
  if (!removable) {
    const containing = await git(['branch', '-r', '--contains', tip], root)
    if (!containing.ok) return 'error'
    removable = containing.stdout.trim() !== ''
  }
  if (!removable) return 'kept'

  const deleted = await git(['branch', '-D', branch], root)
  return deleted.ok ? 'deleted' : 'error'
}

/** One-time cleanup of `session/*` branches left by earlier stage runs; the marker is set only after a clean pass. */
export async function sweepSessionBranches(ctx: Pick<Platform, 'git'>, root: string): Promise<SweepResult> {
  const { git } = ctx
  const marker = await git(['config', '--get', SWEEP_MARKER], root)
  if (marker.ok && marker.stdout.trim() === 'done') return { done: true, deleted: [] }

  const listed = await git(['for-each-ref', '--format=%(refname)\t%(objectname)\t%(worktreepath)', 'refs/heads/session/'], root)
  if (!listed.ok) return { done: false, deleted: [] }

  const deleted: string[] = []
  let clean = true
  for (const line of listed.stdout.split('\n')) {
    const [ref, tip, worktreePath] = line.split('\t')
    if (ref === undefined || tip === undefined || !ref.startsWith('refs/heads/')) continue
    if ((worktreePath ?? '').trim() !== '') continue
    const branch = ref.slice('refs/heads/'.length)
    const outcome = await sweepOne(git, root, branch, tip.trim())
    if (outcome === 'deleted') deleted.push(branch)
    if (outcome === 'error') clean = false
  }

  if (!clean) return { done: false, deleted }
  const marked = await git(['config', SWEEP_MARKER, 'done'], root)
  return { done: marked.ok, deleted }
}
