// Pushes a session's local commits by replaying each through the Git Data API, so GitHub signs them as the app, then moves the checkout onto the signed copies.
import { appendAudit } from '@/main/github/writes/audit'
import { branchTip, createBlob, createCommit, createRef, createTree, updateRef, type GitDataContext, type GitDataTarget, type Step, type TreeEntry } from '@/main/github/writes/git-data'
import { statPath } from '@/main/platform/files'
import type { Clock, EnvGitRunner, OutputEncoding } from '@/types/platform'
import type { PushRefusal, PushResult } from '@/types/push'
import type { RepoId } from '@/utils/repos'

export interface PushContext extends GitDataContext {
  readonly clock: Clock
  readonly git: EnvGitRunner
}

export interface PushTarget extends GitDataTarget {
  readonly repoId: RepoId
  readonly auditDir: string
  readonly cwd: string
  readonly env: Readonly<Record<string, string | undefined>> | null
  readonly protectedBranches: readonly string[]
}

type Move = 'create' | 'update' | 'force'

interface Attempt {
  readonly ctx: PushContext
  readonly target: PushTarget
  readonly branch: string
  readonly calls: string[][]
  /** Local blob shas already uploaded; GitHub gives a blob the same sha. */
  readonly blobs: Set<string>
}

async function git(attempt: Pick<Attempt, 'ctx' | 'target'>, args: readonly string[], encoding?: OutputEncoding): Promise<Step> {
  const { cwd, env } = attempt.target
  const result = await attempt.ctx.git(args, { cwd, env: env ?? undefined, encoding })
  if (result.ok) return { ok: true, stdout: result.stdout }
  const detail = 'stderr' in result ? result.stderr.trim() : ''
  return { ok: false, stderr: detail === '' ? `git ${args[0] ?? ''} failed (${result.kind})` : detail }
}

async function rebasing(attempt: Attempt): Promise<boolean> {
  for (const name of ['rebase-merge', 'rebase-apply']) {
    const path = await git(attempt, ['rev-parse', '--path-format=absolute', '--git-path', name])
    if (path.ok && (await statPath(path.stdout.trim())).ok) return true
  }
  return false
}

const contains = async (attempt: Attempt, commit: string, ancestor: string): Promise<boolean> => (await git(attempt, ['merge-base', '--is-ancestor', ancestor, commit])).ok

interface ReflogEntry {
  readonly sha: string
  readonly action: string
}

/** The earlier reset that moved HEAD from `entries[index]`'s sha onto `tip`, which that entry therefore undid, or -1. */
async function undoneReset(attempt: Attempt, entries: readonly ReflogEntry[], index: number, tip: string): Promise<number> {
  const returnedTo = entries[index]?.sha
  for (let older = index + 1; older < entries.length - 1; older += 1) {
    const entry = entries[older]
    if (entry?.action.startsWith('reset:') && entries[older + 1]?.sha === returnedTo && (await contains(attempt, entry.sha, tip))) return older
  }
  return -1
}

/** Whether HEAD's own history rewrote `tip`; a visit by checkout or an undone reset, or a rebase that was aborted, is not that. */
async function rewrote(attempt: Attempt, tip: string): Promise<boolean> {
  const reflog = await git(attempt, ['reflog', 'show', '--format=%H%x09%gs', 'HEAD'])
  if (!reflog.ok) return false
  const entries = reflog.stdout.split('\n').map((line) => {
    const [sha = '', action = ''] = line.trim().split('\t')
    return { sha, action }
  }).filter((entry) => entry.sha !== '')
  // Newest first; each entry moved HEAD from the sha of the one after it.
  let index = 0
  while (index < entries.length - 1) {
    const { sha, action } = entries[index] ?? { sha: '', action: '' }
    if (/^checkout:|\(abort\):/.test(action)) {
      // HEAD went back to an older state, so what happened in between is not part of it.
      index = entries.findIndex((entry, older) => older > index && entry.sha === sha)
      if (index === -1) return false
      continue
    }
    const undone = action.startsWith('reset:') ? await undoneReset(attempt, entries, index, tip) : -1
    if (undone !== -1) {
      index = undone + 1
      continue
    }
    const from = entries[index + 1]?.sha ?? ''
    const rewrites = /\(start\):|^commit \(amend\):/.test(action) || (action.startsWith('reset:') && (await contains(attempt, tip, sha)))
    if (rewrites && (await contains(attempt, from, tip))) return true
    index += 1
  }
  return false
}

/** A branch that has moved on is only replaced when this worktree rewrote the history at its tip. */
async function moveFor(attempt: Attempt, tip: string | null): Promise<Move | null> {
  if (tip === null) return 'create'
  if (await contains(attempt, 'HEAD', tip)) return 'update'
  return (await rewrote(attempt, tip)) ? 'force' : null
}

async function treeEntry(attempt: Attempt, meta: string, path: string): Promise<{ readonly ok: true; readonly entry: TreeEntry } | { readonly ok: false; readonly stderr: string }> {
  const [oldMode = '', mode = '', , sha = ''] = meta.slice(1).split(' ')
  if (mode === '000000') return { ok: true, entry: { path, mode: oldMode, type: oldMode === '160000' ? 'commit' : 'blob', sha: null } }
  if (mode === '160000') return { ok: true, entry: { path, mode, type: 'commit', sha } }
  if (attempt.blobs.has(sha)) return { ok: true, entry: { path, mode, type: 'blob', sha } }
  const blob = await git(attempt, ['cat-file', 'blob', sha], 'base64')
  if (!blob.ok) return blob
  const bytes = Buffer.from(blob.stdout, 'base64')
  const text = bytes.toString('utf8')
  if (Buffer.from(text, 'utf8').equals(bytes)) return { ok: true, entry: { path, mode, type: 'blob', content: text } }
  const uploaded = await createBlob(attempt.ctx, attempt.target, blob.stdout, attempt.calls)
  if (!uploaded.ok) return uploaded
  attempt.blobs.add(sha)
  return { ok: true, entry: { path, mode, type: 'blob', sha } }
}

/** Uploads `commit`'s changes against its first parent and returns its tree, which must match the local one. */
async function replayTree(attempt: Attempt, commit: string, tree: string, parent: string | undefined): Promise<Step> {
  const range = parent === undefined ? ['--root', commit] : [parent, commit]
  const diff = await git(attempt, ['diff-tree', '-r', '-z', '--raw', '--no-renames', '--no-commit-id', ...range])
  if (!diff.ok) return diff
  const fields = diff.stdout.split('\0')
  const entries: TreeEntry[] = []
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const read = await treeEntry(attempt, fields[index] ?? '', fields[index + 1] ?? '')
    if (!read.ok) return read
    entries.push(read.entry)
  }
  // An empty commit changes nothing, so its tree is already on GitHub.
  if (entries.length === 0 && parent !== undefined) return { ok: true, stdout: tree }
  const base = parent === undefined ? null : await git(attempt, ['rev-parse', `${parent}^{tree}`])
  if (base !== null && !base.ok) return base
  const created = await createTree(attempt.ctx, attempt.target, base === null ? null : base.stdout.trim(), entries, attempt.calls)
  if (!created.ok || created.stdout === tree) return created
  return { ok: false, stderr: `GitHub built a different tree than commit ${commit} has, so the branch wasn't moved.` }
}

/** Recreates every commit origin doesn't have, oldest first, and returns what HEAD became. */
async function replay(attempt: Attempt, head: string, tip: string | null): Promise<{ readonly ok: true; readonly sha: string; readonly commits: number } | { readonly ok: false; readonly stderr: string }> {
  const known = tip !== null && (await git(attempt, ['cat-file', '-e', `${tip}^{commit}`])).ok ? [tip] : []
  const listed = await git(attempt, ['rev-list', '--reverse', '--topo-order', '--parents', 'HEAD', '--not', '--remotes=origin', ...known])
  if (!listed.ok) return listed
  const lines = listed.stdout.split('\n').filter((line) => line.trim() !== '')
  const replaced = new Map<string, string>()
  for (const line of lines) {
    const [commit = '', ...parents] = line.trim().split(' ')
    const raw = await git(attempt, ['cat-file', 'commit', commit])
    if (!raw.ok) return raw
    const headerEnd = raw.stdout.indexOf('\n\n')
    const tree = /^tree (\w+)/.exec(raw.stdout)?.[1] ?? ''
    const built = await replayTree(attempt, commit, tree, parents[0])
    if (!built.ok) return built
    const message = headerEnd === -1 ? '' : raw.stdout.slice(headerEnd + 2)
    const created = await createCommit(attempt.ctx, attempt.target, { message, tree: built.stdout, parents: parents.map((parent) => replaced.get(parent) ?? parent) }, attempt.calls)
    if (!created.ok) return created
    replaced.set(commit, created.stdout)
  }
  return { ok: true, sha: replaced.get(head) ?? head, commits: lines.length }
}

async function record(attempt: Attempt, outcome: { readonly sha: string | null; readonly commits: number; readonly forced: boolean; readonly failure: string | null }): Promise<void> {
  const { ctx, target, branch, calls } = attempt
  await appendAudit(target.auditDir, { at: ctx.clock.now().toISOString(), repo: target.repo, repoId: target.repoId, action: 'branch-push', branch, ...outcome, call: calls.at(-1) ?? null, result: outcome.failure === null ? 'applied' : 'failed' })
}

async function failed(attempt: Attempt, message: string, forced = false): Promise<PushResult> {
  await record(attempt, { sha: null, commits: 0, forced, failure: message })
  return { kind: 'failed', branch: attempt.branch, message }
}

async function moved(attempt: Attempt, forced: boolean): Promise<PushResult> {
  await record(attempt, { sha: null, commits: 0, forced, failure: `${attempt.branch} has commits this worktree didn't build on.` })
  return { kind: 'refused', reason: 'branch-moved', branch: attempt.branch }
}

async function send(attempt: Attempt, head: string): Promise<PushResult> {
  const { ctx, target, branch, calls } = attempt
  const before = await branchTip(ctx, target.repo, branch, calls)
  if (!before.ok) return failed(attempt, before.stderr)
  if (before.tip === head) return { kind: 'up-to-date', branch, sha: head }
  const move = await moveFor(attempt, before.tip)
  if (move === null) return moved(attempt, false)
  const forced = move === 'force'

  const replayed = await replay(attempt, head, before.tip)
  if (!replayed.ok) return failed(attempt, replayed.stderr, forced)
  // GitHub has no lease on a ref update, so the tip is read again right before the move.
  const current = await branchTip(ctx, target.repo, branch, calls)
  if (!current.ok) return failed(attempt, current.stderr, forced)
  if (current.tip !== before.tip) return moved(attempt, forced)
  const ref = move === 'create' ? await createRef(ctx, target, branch, replayed.sha, calls) : await updateRef(ctx, target, branch, replayed.sha, forced, calls)
  if (!ref.ok) {
    // A dropped response can follow a move GitHub applied, so the branch is read before calling it failed.
    const after = await branchTip(ctx, target.repo, branch, [])
    if (!after.ok || after.tip !== replayed.sha) return failed(attempt, ref.stderr, forced)
  }

  const pushed = { branch, sha: replayed.sha, commits: replayed.commits, forced }
  await record(attempt, { sha: replayed.sha, commits: replayed.commits, forced, failure: null })
  const synced = (await git(attempt, ['fetch', '--no-tags', 'origin', `refs/heads/${branch}`])).ok && (await git(attempt, ['reset', '--soft', replayed.sha])).ok
  return { kind: synced ? 'pushed' : 'unsynced', ...pushed }
}

export async function pushBranch(ctx: PushContext, target: PushTarget, name: string): Promise<PushResult> {
  const branch = name.replace(/^refs\/heads\//, '')
  const attempt: Attempt = { ctx, target, branch, calls: [], blobs: new Set() }
  const refused = (reason: PushRefusal): PushResult => ({ kind: 'refused', reason, branch })

  const checked = await git(attempt, ['check-ref-format', '--branch', branch])
  if (!checked.ok || checked.stdout.trim() !== branch) return refused('invalid-branch')
  if (target.protectedBranches.includes(branch)) return refused('protected')
  const head = await git(attempt, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])
  if (!head.ok) return refused('no-commit')
  if (await rebasing(attempt)) return refused('rebase-in-progress')
  return send(attempt, head.stdout.trim())
}
