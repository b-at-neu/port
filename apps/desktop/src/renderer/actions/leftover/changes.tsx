// The body of the discard confirm: what the worktree would lose, read when the dialog opens.
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { useIpcQuery } from '@/renderer/data/query'
import type { RepoId } from '@/utils/repos'
import { CHANGES_UNREADABLE, CHANGES_WARNING, changesLead, changesNone } from '@/renderer/actions/leftover/copy'

export function folderOf(path: string): string {
  return path.split(/[\\/]/).filter((part) => part !== '').pop() ?? path
}

export function LeftoverChanges({ repoId, path }: { readonly repoId: RepoId; readonly path: string }) {
  const changes = useIpcQuery('worktrees.changes', { id: repoId, path })
  const folder = folderOf(path)

  if (changes.data === undefined && !changes.isError) {
    return (
      <div className="space-y-1">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-3/5" />
      </div>
    )
  }
  if (changes.data === undefined || !changes.data.ok) return <p>{CHANGES_UNREADABLE}</p>
  if (changes.data.paths.length === 0) return <p>{changesNone(folder)}</p>
  return (
    <>
      <p>{changesLead(folder)}</p>
      <ul className="list-inside list-disc wrap-anywhere">
        {changes.data.paths.map((changed) => (
          <li key={changed} className="font-mono">
            {changed}
          </li>
        ))}
      </ul>
      <p>{CHANGES_WARNING}</p>
    </>
  )
}
