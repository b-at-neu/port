// Creates and releases the worktrees stage sessions run in, always from a fresh fetch of origin and never from the main checkout's HEAD.
import type { CommandResult, GitRunner } from '@/types/platform'
import type { CreateStageWorktreeParams, CreateStageWorktreeResult, DiscardWorktreeOutcome } from '@/types/workspace'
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

function isStageFolder(root: string, path: string, token: string): boolean {
  if (!ops.samePath(ops.dirname(path), ops.join(root, '.claude', 'worktrees'))) return false
  return new RegExp(`^(plan|impl|review|revise)-${token}(-[0-9a-f]{6})?$`).test(ops.basename(path))
}

/** Whether `path` is shaped like a stage worktree of any ticket: directly under `.claude/worktrees`, named `<agent>-<token>[-<hex6>]`. */
export function isStageWorktree(root: string, path: string): boolean {
  return isStageFolder(root, path, '(?:[A-Za-z0-9]+-)?[0-9]+')
}

/** The paths `git status` reports in a worktree, or `null` when the read fails — callers treat `null` as "not safe to force". */
export async function dirtyPaths(git: GitRunner, root: string): Promise<readonly string[] | null> {
  const status = await git(['status', '--porcelain', '--untracked-files=all'], root)
  if (!status.ok) return null
  return status.stdout.split('\n').filter((line) => line.trim() !== '').map((line) => line.slice(3).replace(/^"|"$/g, ''))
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
  console.info('[worktree] removed ' + path + ' (leftover discarded)')
  return { kind: 'removed' }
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

  const base = `${params.agent}-${tokenOf(params)}`
  const folder = (await ctx.fs.exists(ops.join(root, '.claude', 'worktrees', base))) ? `${base}-${hex6(random)}` : base
  const path = ops.join(root, '.claude', 'worktrees', folder)

  const added = await git(['worktree', 'add', '--detach', path, baseSha], root)
  if (!added.ok) return failed(`git worktree add failed: ${reasonOf(added)}`)

  const ignored = await ensureIgnored(ctx, root, `.claude/worktrees/${folder}`)
  if (!ignored.ok) {
    await git(['worktree', 'remove', '--force', path], root)
    return failed(ignored.message)
  }

  return { ok: true, path, branch, baseSha, baseLabel }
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
