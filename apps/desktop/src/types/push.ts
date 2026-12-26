import type { RepoId } from '@/utils/repos'

export interface PushRequest {
  readonly cwd: string
  readonly repoId: RepoId | null
  /** The session's env, whose credential helper reads the branch back after the push. */
  readonly env: Readonly<Record<string, string | undefined>> | null
  readonly branch: string
}

export type PushRefusal = 'unregistered' | 'invalid-branch' | 'protected' | 'no-commit' | 'rebase-in-progress' | 'branch-moved'

export interface PushedBranch {
  readonly branch: string
  readonly sha: string
  readonly commits: number
  readonly forced: boolean
}

export type PushResult =
  | ({ readonly kind: 'pushed' } & PushedBranch)
  | ({ readonly kind: 'unsynced' } & PushedBranch)
  | { readonly kind: 'up-to-date'; readonly branch: string; readonly sha: string }
  | { readonly kind: 'refused'; readonly reason: PushRefusal; readonly branch: string }
  | { readonly kind: 'failed'; readonly branch: string; readonly message: string }
