// The release writer: the bump commit built and signed in the local clone (the operator's checkout is never touched), the two pull requests and the release itself. One audit entry per attempt; no ownership gate, since a release writes no pipeline label.
import { randomUUID } from 'node:crypto'
import { describe } from '@/main/github/release'
import type { GitHubWriteContext } from '@/main/github/context'
import { splitRepo } from '@/main/github/writes/apply'
import { git as defaultGit } from '@/main/platform/git'
import { pathOps } from '@/main/platform/paths'
import { removeFile, writeTextFile } from '@/main/platform/files'
import { appendAudit } from '@/main/github/writes/audit'
import type { CommandResult } from '@/types/platform'
import type { GitHubRepoRef } from '@/types/github'
import type { BranchHead, ReleaseAuditAction, ReleaseAuditEntry, ReleaseWriteContext, ReleaseWriteResult, VersionFileWrite } from '@/types/release'
import { bumpBranchName, bumpSubject, releasePrTitle, releaseTag } from '@/utils/release/format'

async function record<Outcome extends ReleaseWriteResult>(ctx: GitHubWriteContext, request: ReleaseWriteContext, action: ReleaseAuditAction, call: readonly string[] | null, outcome: Outcome): Promise<Outcome> {
  const entry: ReleaseAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: request.repo,
    repoId: request.repoId,
    action,
    version: request.version,
    call,
    result: outcome.ok ? 'applied' : 'failed',
    failure: outcome.ok ? null : outcome.stderr,
  }
  await appendAudit(request.auditDir, entry)
  return outcome
}

// The scratch file is deleted in a `finally`; argv-length limits on Windows are why bodies never go inline.
async function withScratch(request: ReleaseWriteContext, name: string, text: string, use: (path: string) => Promise<ReleaseWriteResult>): Promise<{ readonly path: string; readonly result: ReleaseWriteResult }> {
  const path = pathOps.join(request.scratchDir, `release-${name}-${randomUUID()}.txt`)
  const written = await writeTextFile(path, text)
  if (!written.ok) return { path, result: { ok: false, stderr: written.message } }
  try {
    return { path, result: await use(path) }
  } finally {
    await removeFile(path)
  }
}

async function run(ctx: GitHubWriteContext, repo: GitHubRepoRef, argv: readonly string[]): Promise<ReleaseWriteResult> {
  const result = await ctx.ghWrite(repo, argv)
  return result.ok ? { ok: true, stdout: result.stdout } : { ok: false, stderr: describe(result) }
}

function describeGit(result: Exclude<CommandResult, { ok: true }>): string {
  switch (result.kind) {
    case 'nonzero':
      return result.stderr.trim() !== '' ? result.stderr.trim() : result.stdout.trim() !== '' ? result.stdout.trim() : `git exited ${String(result.code)}`
    case 'timeout':
      return `git timed out after ${String(result.timeoutMs)} ms`
    default:
      return `git ${result.kind}`
  }
}

const SIGN_TIMEOUT_MS = 120_000

function signingFailure(detail: string): string {
  return `Couldn't sign the bump commit, so nothing was pushed. The app signs with your git config (user.signingkey, gpg.format): check the key is set and its agent is unlocked, then try again.\n\n${detail}`
}

interface GitCall {
  readonly args: readonly string[]
  readonly env?: NodeJS.ProcessEnv
  readonly timeoutMs?: number
}

// Each call is remembered as the audit's `call`, so a failure names the git command that ran last.
function bumpGit(request: ReleaseWriteContext, trace: { last: readonly string[] | null }): (call: GitCall) => Promise<{ readonly ok: true; readonly stdout: string } | { readonly ok: false; readonly detail: string }> {
  return async ({ args, env, timeoutMs }) => {
    trace.last = ['git', ...args]
    const result = await (request.git ?? defaultGit)(args, { cwd: request.root, env, timeoutMs })
    return result.ok ? { ok: true, stdout: result.stdout } : { ok: false, detail: describeGit(result) }
  }
}

type BumpStep = { readonly ok: true; readonly sha: string } | { readonly ok: false; readonly stderr: string; readonly race?: true }

interface BumpParams {
  readonly head: BranchHead
  readonly files: readonly VersionFileWrite[]
  readonly integration: string
  /** The tip of the leftover branch being replaced; `null` when none should exist. */
  readonly replace: string | null
}

async function buildBump(request: ReleaseWriteContext, params: BumpParams, indexPath: string, git: ReturnType<typeof bumpGit>): Promise<BumpStep> {
  const branch = bumpBranchName(request.version)
  const fetched = await git({ args: ['fetch', '--no-tags', 'origin', `refs/heads/${params.integration}`] })
  if (!fetched.ok) return { ok: false, stderr: fetched.detail }
  const known = await git({ args: ['cat-file', '-e', `${params.head.oid}^{commit}`] })
  if (!known.ok) return { ok: false, stderr: `origin in ${request.root} doesn't have ${params.head.oid} — check that this clone's origin is ${request.repo}.` }
  const existing = await git({ args: ['ls-remote', '--heads', 'origin', `refs/heads/${branch}`] })
  if (!existing.ok) return { ok: false, stderr: existing.detail }
  const remoteTip = existing.stdout.trim().split(/\s+/)[0] ?? ''
  if (remoteTip !== (params.replace ?? '')) return { ok: false, stderr: `${branch} changed on origin while this release was being cut.`, race: true }

  const env = { ...process.env, GIT_INDEX_FILE: indexPath }
  const read = await git({ args: ['read-tree', params.head.tree], env })
  if (!read.ok) return { ok: false, stderr: read.detail }
  for (const file of params.files) {
    const staged = await withScratch(request, 'blob', file.content, async (path) => {
      const blob = await git({ args: ['hash-object', '-w', '--no-filters', '--', path], env })
      if (!blob.ok) return { ok: false, stderr: blob.detail }
      const added = await git({ args: ['update-index', '--add', '--cacheinfo', `100644,${blob.stdout.trim()},${file.path}`], env })
      return added.ok ? { ok: true, stdout: '' } : { ok: false, stderr: added.detail }
    })
    if (!staged.result.ok) return { ok: false, stderr: staged.result.stderr }
  }
  const tree = await git({ args: ['write-tree'], env })
  if (!tree.ok) return { ok: false, stderr: tree.detail }

  const committed = await git({ args: ['commit-tree', tree.stdout.trim(), '-p', params.head.oid, '-S', '-m', bumpSubject(request.version)], env, timeoutMs: SIGN_TIMEOUT_MS })
  if (!committed.ok) return { ok: false, stderr: signingFailure(committed.detail) }
  const sha = committed.stdout.trim()
  const header = await git({ args: ['cat-file', 'commit', sha] })
  if (!header.ok) return { ok: false, stderr: header.detail }
  if (!/^gpgsig(-sha256)? /m.test(header.stdout.split(/\r?\n\r?\n/)[0] ?? '')) return { ok: false, stderr: signingFailure('git produced a commit with no signature.') }

  const lease = params.replace === null ? [] : [`--force-with-lease=refs/heads/${branch}:${params.replace}`]
  const pushed = await git({ args: ['push', ...lease, 'origin', `${sha}:refs/heads/${branch}`] })
  return pushed.ok ? { ok: true, sha } : { ok: false, stderr: pushed.detail }
}

export type BumpBranchResult = ReleaseWriteResult | { readonly ok: false; readonly stderr: string; readonly race: true }

/**
 * Builds the bump commit in the registered clone under a throwaway index, signs it with the operator's own git config and
 * pushes it to `bump/v<version>` — a new branch, or over `replace` with a lease. The checkout, its index and its HEAD are never touched, and an unsigned commit is never pushed.
 */
export async function createBumpBranch(ctx: GitHubWriteContext, request: ReleaseWriteContext, params: BumpParams): Promise<BumpBranchResult> {
  const trace: { last: readonly string[] | null } = { last: null }
  const indexPath = pathOps.join(request.scratchDir, `release-index-${randomUUID()}`)
  try {
    const built = await buildBump(request, params, indexPath, bumpGit(request, trace))
    const outcome: BumpBranchResult = built.ok ? { ok: true, stdout: built.sha } : built.race === true ? { ok: false, stderr: built.stderr, race: true } : { ok: false, stderr: built.stderr }
    return await record(ctx, request, 'release-bump', trace.last, outcome)
  } finally {
    await removeFile(indexPath)
    await removeFile(`${indexPath}.lock`)
  }
}

async function createPr(ctx: GitHubWriteContext, request: ReleaseWriteContext, params: { readonly base: string; readonly head: string; readonly title: string; readonly body: string; readonly assignee: string | null }): Promise<ReleaseWriteResult> {
  let argv: readonly string[] | null = null
  const repo = splitRepo(request.repo)
  const { result } = await withScratch(request, 'pr', params.body, (path) => {
    argv = ['pr', 'create', '--repo', request.repo, '--base', params.base, '--head', params.head, '--title', params.title, '--body-file', path, ...(params.assignee === null ? [] : ['--assignee', params.assignee])]
    return run(ctx, repo, argv)
  })
  return record(ctx, request, 'release-pr', argv, result)
}

export function openBumpPr(ctx: GitHubWriteContext, request: ReleaseWriteContext, params: { readonly integration: string }): Promise<ReleaseWriteResult> {
  const body = `Bumps the version to v${request.version} ahead of its release.\n`
  return createPr(ctx, request, { base: params.integration, head: bumpBranchName(request.version), title: bumpSubject(request.version), body, assignee: null })
}

/** `assignee` is the signed-in login the status read resolved; `null` leaves the pull request unassigned. */
export function openReleasePr(ctx: GitHubWriteContext, request: ReleaseWriteContext, params: { readonly production: string; readonly integration: string; readonly body: string; readonly assignee: string | null }): Promise<ReleaseWriteResult> {
  return createPr(ctx, request, { base: params.production, head: params.integration, title: releasePrTitle(request.version), body: params.body, assignee: params.assignee })
}

/** Creates the release and its tag at `target`, or on a tag that already exists with `verifyTag`, which never makes a tag. */
export async function publishRelease(ctx: GitHubWriteContext, request: ReleaseWriteContext, params: { readonly target: string | null; readonly notes: string }): Promise<ReleaseWriteResult> {
  const tag = releaseTag(request.version)
  let argv: readonly string[] | null = null
  const repo = splitRepo(request.repo)
  const { result } = await withScratch(request, 'notes', params.notes, (path) => {
    argv = ['release', 'create', tag, '--repo', request.repo, ...(params.target === null ? ['--verify-tag'] : ['--target', params.target]), '--title', tag, '--notes-file', path, '--latest']
    return run(ctx, repo, argv)
  })
  return record(ctx, request, 'release-publish', argv, result)
}
