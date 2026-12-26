// The git data API calls every port-authored commit goes through. No author or committer is sent, so GitHub signs each commit as the app.
import { randomUUID } from 'node:crypto'
import { describe } from '@/main/github/release'
import type { GitHubWriteContext } from '@/main/github/context'
import { splitRepo } from '@/main/github/writes/apply'
import { pathOps } from '@/main/platform/paths'
import { removeFile, writeTextFile } from '@/main/platform/files'
import type { GitHubRepoRef } from '@/types/github'

export type Step = { readonly ok: true; readonly stdout: string } | { readonly ok: false; readonly stderr: string }

export type GitDataContext = Pick<GitHubWriteContext, 'ghWrite'>

export interface GitDataTarget {
  readonly repo: string
  readonly scratchDir: string
}

export interface TreeEntry {
  readonly path: string
  readonly mode: string
  readonly type: 'blob' | 'commit'
  readonly content?: string
  /** `null` deletes the path. */
  readonly sha?: string | null
}

// Scratch files, because argv-length limits on Windows are why bodies never go inline.
export async function withScratch(request: Pick<GitDataTarget, 'scratchDir'>, name: string, text: string, use: (path: string) => Promise<Step>): Promise<Step> {
  const path = pathOps.join(request.scratchDir, `${name}-${randomUUID()}.txt`)
  const written = await writeTextFile(path, text)
  if (!written.ok) return { ok: false, stderr: written.message }
  try {
    return await use(path)
  } finally {
    await removeFile(path)
  }
}

export async function run(ctx: GitDataContext, repo: GitHubRepoRef, argv: readonly string[]): Promise<Step> {
  const result = await ctx.ghWrite(repo, argv)
  return result.ok ? { ok: true, stdout: result.stdout } : { ok: false, stderr: describe(result) }
}

/** One JSON request to `repos/<repo>/<endpoint>`; every argv that runs is appended to `calls`. */
export async function sendJson(ctx: GitDataContext, target: GitDataTarget, method: 'POST' | 'PATCH', endpoint: string, body: unknown, jq: string, calls: string[][]): Promise<Step> {
  const sent = await withScratch(target, `git-data-${endpoint.replaceAll('/', '-')}`, JSON.stringify(body), (path) => {
    const argv = ['api', '--method', method, `repos/${target.repo}/${endpoint}`, '--input', path, '--jq', jq]
    calls.push(argv)
    return run(ctx, splitRepo(target.repo), argv)
  })
  return sent.ok ? { ok: true, stdout: sent.stdout.trim() } : sent
}

function refPath(branch: string): string {
  return branch.split('/').map(encodeURIComponent).join('/')
}

export type BranchTip = { readonly ok: true; readonly tip: string | null } | { readonly ok: false; readonly stderr: string }

/** `tip` is `null` for a branch GitHub doesn't have. */
export async function branchTip(ctx: GitDataContext, repo: string, branch: string, calls: string[][] = []): Promise<BranchTip> {
  const argv = ['api', `repos/${repo}/git/ref/heads/${refPath(branch)}`, '--jq', '.object.sha']
  calls.push(argv)
  const result = await ctx.ghWrite(splitRepo(repo), argv)
  if (result.ok) return { ok: true, tip: result.stdout.trim() }
  return result.kind === 'http-not-found' ? { ok: true, tip: null } : { ok: false, stderr: describe(result) }
}

/** `baseTree` is `null` for a commit with no parent. */
export function createTree(ctx: GitDataContext, target: GitDataTarget, baseTree: string | null, entries: readonly TreeEntry[], calls: string[][]): Promise<Step> {
  return sendJson(ctx, target, 'POST', 'git/trees', { ...(baseTree === null ? {} : { base_tree: baseTree }), tree: entries }, '.sha', calls)
}

export function createBlob(ctx: GitDataContext, target: GitDataTarget, base64: string, calls: string[][]): Promise<Step> {
  return sendJson(ctx, target, 'POST', 'git/blobs', { content: base64, encoding: 'base64' }, '.sha', calls)
}

export function createCommit(ctx: GitDataContext, target: GitDataTarget, commit: { readonly message: string; readonly tree: string; readonly parents: readonly string[] }, calls: string[][]): Promise<Step> {
  return sendJson(ctx, target, 'POST', 'git/commits', { message: commit.message, tree: commit.tree, parents: commit.parents }, '.sha', calls)
}

export function createRef(ctx: GitDataContext, target: GitDataTarget, branch: string, sha: string, calls: string[][]): Promise<Step> {
  return sendJson(ctx, target, 'POST', 'git/refs', { ref: `refs/heads/${branch}`, sha }, '.object.sha', calls)
}

export function updateRef(ctx: GitDataContext, target: GitDataTarget, branch: string, sha: string, force: boolean, calls: string[][]): Promise<Step> {
  return sendJson(ctx, target, 'PATCH', `git/refs/heads/${refPath(branch)}`, { sha, force }, '.object.sha', calls)
}

export function refExists(stderr: string): boolean {
  return /reference already exists/i.test(stderr)
}
