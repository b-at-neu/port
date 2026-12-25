// Extends an open analyze pull request: one more commit on its branch through the Git Data API (a plain, non-force ref update), then a rewrite of its description. Never merges or force-updates.
import type { GitHubWriteContext } from '@/main/github/context'
import { run, withScratch, type Step } from '@/main/github/writes/config-pr'
import { splitRepo } from '@/main/github/writes/apply'
import type { BranchHead } from '@/types/release'
import type { AllowWriteContext } from '@/types/writes'

export interface AppendCommitRequest {
  readonly head: BranchHead
  readonly files: readonly { readonly path: string; readonly content: string }[]
  readonly branch: string
  readonly commitMessage: string
}

export type StepResult = { readonly ok: true } | { readonly ok: false; readonly message: string }

async function post(ctx: GitHubWriteContext, request: AllowWriteContext, method: 'POST' | 'PATCH', endpoint: string, body: unknown, jq: string, calls: string[][]): Promise<Step> {
  const repo = splitRepo(request.repo)
  return withScratch(request, endpoint.replaceAll('/', '-'), JSON.stringify(body), (path) => {
    const argv = ['api', '--method', method, `repos/${request.repo}/${endpoint}`, '--input', path, '--jq', jq]
    calls.push(argv)
    return run(ctx, repo, argv)
  })
}

/** Commits `files` on top of `head` and moves the branch to it; every argv that runs is appended to `calls`. */
export async function appendCommit(ctx: GitHubWriteContext, request: AllowWriteContext, params: AppendCommitRequest, calls: string[][]): Promise<StepResult> {
  const entries = params.files.map((file) => ({ path: file.path, mode: '100644', type: 'blob', content: file.content }))
  const tree = await post(ctx, request, 'POST', 'git/trees', { base_tree: params.head.tree, tree: entries }, '.sha', calls)
  if (!tree.ok) return { ok: false, message: tree.stderr }
  const commit = await post(ctx, request, 'POST', 'git/commits', { message: params.commitMessage, tree: tree.stdout.trim(), parents: [params.head.oid] }, '.sha', calls)
  if (!commit.ok) return { ok: false, message: commit.stderr }
  const moved = await post(ctx, request, 'PATCH', `git/refs/heads/${params.branch}`, { sha: commit.stdout.trim(), force: false }, '.object.sha', calls)
  return moved.ok ? { ok: true } : { ok: false, message: moved.stderr }
}

export async function editPrBody(ctx: GitHubWriteContext, request: AllowWriteContext, number: number, body: string, calls: string[][]): Promise<StepResult> {
  const edited = await post(ctx, request, 'PATCH', `pulls/${String(number)}`, { body }, '.number', calls)
  return edited.ok ? { ok: true } : { ok: false, message: edited.stderr }
}
