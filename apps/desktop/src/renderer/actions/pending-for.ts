import type { RepoId } from '@/utils/repos'

/** True only when the pending mutation input names this same item, so one ticket's write never loads another's controls. */
export function pendingFor(input: { readonly repoId: RepoId; readonly number: number } | null, item: { readonly repoId: RepoId; readonly number: number }): boolean {
  return input !== null && input.repoId === item.repoId && input.number === item.number
}
