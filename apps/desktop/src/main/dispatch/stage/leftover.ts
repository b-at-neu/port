// A run that finished but whose worktree could not be removed is a leftover, not an interruption.
import type { GitRunner } from '@/types/platform'
import type { InterruptedStage } from '@/types/stage'
import { dirtyPaths } from '@/main/repos/worktree/stage-worktree'

const LOCKFILES: ReadonlySet<string> = new Set(['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'])

/** The paths that aren't package-manager lockfiles, which a bootstrap rewrites and never holds work. */
export function workPathsOf(paths: readonly string[]): readonly string[] {
  return paths.filter((path) => !LOCKFILES.has(path.split('/').pop() ?? path))
}

/** True when the list is non-empty and every path is a lockfile. */
export function isLockfileOnly(paths: readonly string[]): boolean {
  return paths.length > 0 && workPathsOf(paths).length === 0
}

/** Restores the lockfiles a bootstrap rewrote so the worktree is clean and a plain removal succeeds; `false` when something else is dirty or the restore fails, so the worktree is kept. */
export async function restoreLockfiles(git: GitRunner, path: string): Promise<boolean> {
  const dirty = await dirtyPaths(git, path)
  if (dirty === null || !isLockfileOnly(dirty)) return false
  const restored = await git(['restore', '--source=HEAD', '--staged', '--worktree', '--', ...dirty], path)
  return restored.ok
}

/** Only the cleanup failed: the run itself handed back, or its ticket moved on. */
export function isLeftover(entry: Pick<InterruptedStage, 'reason'>): boolean {
  return entry.reason === 'cleanup-failed'
}
