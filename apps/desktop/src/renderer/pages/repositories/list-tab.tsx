// Settings › Repositories — one collapsible RepoEntry per registered repository, with Add repository and Rescan on the toolbar.
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSearch } from '@tanstack/react-router'
import { FolderGit2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { EmptyState } from '@/renderer/components/empty-state'
import { ReadinessStates } from '@/renderer/components/readiness-states'
import { useReadiness } from '@/renderer/components/use-readiness'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { ipcQueryOptions, useIpcQuery } from '@/renderer/data/query'
import { repoPillDependencies } from '@/renderer/app/repo-pill'
import { repoRunPill } from '@/renderer/app/pipelines-model'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { ADD_REPOSITORY, ADD_REPOSITORY_EMPTY, REPOSITORIES_EMPTY, repositoriesCount, RESCAN } from '@/renderer/pages/repositories/copy'
import { addResultToast, repositoriesDependency } from '@/renderer/pages/repositories/model'
import { RepoEntry } from '@/renderer/pages/repositories/repo-entry'
import type { RepoId } from '@/utils/repos'

export function RepositoriesTab() {
  const search = useSearch({ from: ROUTE_IDS.settings })
  const queryClient = useQueryClient()
  const reposQuery = useIpcQuery('repos.list')
  const snapshot = useIpcQuery('board.snapshot')
  const sessions = useIpcQuery('session.list')
  const refresh = useActionMutation('board.refresh', {
    onResult: (fresh) => queryClient.setQueryData(ipcQueryOptions('board.snapshot').queryKey, fresh),
  })
  const { readiness } = useReadiness(repoPillDependencies(snapshot), [() => refresh.request({})])
  const repositories = reposQuery.data?.ok === true ? reposQuery.data.repositories : []

  const [collapsed, setCollapsed] = useState<ReadonlySet<RepoId>>(() => new Set())
  const [focused, setFocused] = useState<RepoId | null>(null)
  const scrolledTo = useRef<RepoId | null>(null)
  const target = search.repo ?? focused

  const add = useActionMutation('repos.add', {
    toast: { result: addResultToast },
    invalidates: ['repos.list'],
    onResult: (result) => {
      if (result.ok && result.outcome === 'already-registered') {
        scrolledTo.current = null
        setFocused(result.existing)
      }
    },
  })

  function toggle(id: RepoId): void {
    setCollapsed((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  // The entry the URL or an "already added" reply names scrolls into view once.
  function scrollIntoViewOnce(id: RepoId, node: HTMLElement | null): void {
    if (node === null || target !== id || scrolledTo.current === id) return
    scrolledTo.current = id
    node.scrollIntoView({ block: 'start' })
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-small text-muted-foreground">{repositoriesCount(repositories.length)}</span>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="small" onClick={() => void reposQuery.refetch()} disabled={reposQuery.isFetching}>
            {RESCAN}
          </Button>
          <Button size="small" onClick={() => add.request(undefined)} disabled={add.pending}>
            {ADD_REPOSITORY}
          </Button>
        </div>
      </div>
      <ReadinessStates
        deps={[repositoriesDependency(reposQuery)]}
        retries={[reposQuery.refetch]}
        isEmpty={reposQuery.data?.ok === true && reposQuery.data.repositories.length === 0}
        loading={
          <div className="flex flex-col gap-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        }
        empty={<EmptyState icon={FolderGit2} message={REPOSITORIES_EMPTY} action={{ label: ADD_REPOSITORY_EMPTY, onClick: () => add.request(undefined) }} className="py-6" />}
      >
        <div className="flex flex-col gap-8">
          {repositories.map((entry) => (
            <div key={entry.id} ref={(node) => scrollIntoViewOnce(entry.id, node)}>
              <RepoEntry
                entry={entry}
                runPill={repoRunPill(readiness, snapshot.data, entry.id, sessions.data ?? [])}
                collapsed={collapsed.has(entry.id)}
                onToggle={() => toggle(entry.id)}
              />
            </div>
          ))}
        </div>
      </ReadinessStates>
    </div>
  )
}
