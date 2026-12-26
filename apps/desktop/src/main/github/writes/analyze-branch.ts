// Extends an open analyze pull request: one more commit on its branch through the Git Data API (a plain, non-force ref update), then a rewrite of its description. Never merges or force-updates.
import type { GitHubWriteContext } from '@/main/github/context'
import { createCommit, createTree, sendJson, updateRef, type TreeEntry } from '@/main/github/writes/git-data'
import type { BranchHead } from '@/types/release'
import type { AllowWriteContext } from '@/types/writes'

export interface AppendCommitRequest {
  readonly head: BranchHead
  readonly files: readonly { readonly path: string; readonly content: string }[]
  readonly branch: string
  readonly commitMessage: string
}

export type StepResult = { readonly ok: true } | { readonly ok: false; readonly message: string }

/** Commits `files` on top of `head` and moves the branch to it; every argv that runs is appended to `calls`. */
export async function appendCommit(ctx: GitHubWriteContext, request: AllowWriteContext, params: AppendCommitRequest, calls: string[][]): Promise<StepResult> {
  const entries = params.files.map((file): TreeEntry => ({ path: file.path, mode: '100644', type: 'blob', content: file.content }))
  const tree = await createTree(ctx, request, params.head.tree, entries, calls)
  if (!tree.ok) return { ok: false, message: tree.stderr }
  const commit = await createCommit(ctx, request, { message: params.commitMessage, tree: tree.stdout, parents: [params.head.oid] }, calls)
  if (!commit.ok) return { ok: false, message: commit.stderr }
  const moved = await updateRef(ctx, request, params.branch, commit.stdout, false, calls)
  return moved.ok ? { ok: true } : { ok: false, message: moved.stderr }
}

export async function editPrBody(ctx: GitHubWriteContext, request: AllowWriteContext, number: number, body: string, calls: string[][]): Promise<StepResult> {
  const edited = await sendJson(ctx, request, 'PATCH', `pulls/${String(number)}`, { body }, '.number', calls)
  return edited.ok ? { ok: true } : { ok: false, message: edited.stderr }
}
