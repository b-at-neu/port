// The release writer: the bump commit through the Git Data API (the operator's checkout is never touched), the two pull requests and the release itself. One audit entry per attempt; no ownership gate, since a release writes no pipeline label.
import type { GitHubWriteContext } from '@/main/github/context'
import { splitRepo } from '@/main/github/writes/apply'
import { appendAudit } from '@/main/github/writes/audit'
import { branchTip, createCommit, createRef, createTree, refExists, run, updateRef, withScratch, type TreeEntry } from '@/main/github/writes/git-data'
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

interface BumpParams {
  readonly head: BranchHead
  readonly files: readonly VersionFileWrite[]
  /** The tip of the leftover branch being replaced; `null` when none should exist. */
  readonly replace: string | null
}

export type BumpBranchResult = ReleaseWriteResult | { readonly ok: false; readonly stderr: string; readonly race: true }

async function buildBump(ctx: GitHubWriteContext, request: ReleaseWriteContext, params: BumpParams, calls: string[][]): Promise<BumpBranchResult> {
  const branch = bumpBranchName(request.version)
  const raced = { ok: false, stderr: `${branch} changed on origin while this release was being cut.`, race: true } as const
  const entries = params.files.map((file): TreeEntry => ({ path: file.path, mode: '100644', type: 'blob', content: file.content }))
  const tree = await createTree(ctx, request, params.head.tree, entries, calls)
  if (!tree.ok) return tree
  const commit = await createCommit(ctx, request, { message: bumpSubject(request.version), tree: tree.stdout, parents: [params.head.oid] }, calls)
  if (!commit.ok) return commit

  if (params.replace === null) {
    const created = await createRef(ctx, request, branch, commit.stdout, calls)
    if (created.ok) return { ok: true, stdout: commit.stdout }
    return refExists(created.stderr) ? raced : created
  }
  // GitHub has no lease on a ref update, so the tip is read again right before the forced move.
  const current = await branchTip(ctx, request.repo, branch, calls)
  if (!current.ok) return current
  if (current.tip !== params.replace) return raced
  const moved = await updateRef(ctx, request, branch, commit.stdout, true, calls)
  return moved.ok ? { ok: true, stdout: commit.stdout } : moved
}

/** Commits the bumped files onto `head` and points `bump/v<version>` at it: a new branch, or the leftover one still at `replace`. */
export async function createBumpBranch(ctx: GitHubWriteContext, request: ReleaseWriteContext, params: BumpParams): Promise<BumpBranchResult> {
  const calls: string[][] = []
  const outcome = await buildBump(ctx, request, params, calls)
  return record(ctx, request, 'release-bump', calls.at(-1) ?? null, outcome)
}

async function createPr(ctx: GitHubWriteContext, request: ReleaseWriteContext, params: { readonly base: string; readonly head: string; readonly title: string; readonly body: string; readonly assignee: string | null }): Promise<ReleaseWriteResult> {
  let argv: readonly string[] | null = null
  const repo = splitRepo(request.repo)
  const result = await withScratch(request, 'release-pr', params.body, (path) => {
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
  const result = await withScratch(request, 'release-notes', params.notes, (path) => {
    argv = ['release', 'create', tag, '--repo', request.repo, ...(params.target === null ? ['--verify-tag'] : ['--target', params.target]), '--title', tag, '--notes-file', path, '--latest']
    return run(ctx, repo, argv)
  })
  return record(ctx, request, 'release-publish', argv, result)
}
