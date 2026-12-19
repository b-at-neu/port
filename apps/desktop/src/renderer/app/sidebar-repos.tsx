// The sidebar body — one collapsible group per repository, then the sessions that belong to none.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from '@tanstack/react-router'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useReadiness } from '@/renderer/components/use-readiness'
import { repoPillDependencies } from '@/renderer/app/repo-pill'
import { FolderGit2 } from 'lucide-react'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { EmptyState } from '@/renderer/components/empty-state'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { RepoGroup } from '@/renderer/components/repo-group'
import type { RepoCountView } from '@/renderer/components/repo-group'
import { needsYouCountErrorCopy } from '@/renderer/pages/needs-you/copy'
import { ipcQueryOptions, useIpcQuery } from '@/renderer/data/query'
import { pipelinesModel } from '@/renderer/app/pipelines-model'
import type { LinearKeyState } from '@/renderer/app/pipelines-model'
import { activeRepoScreen } from '@/renderer/app/repo-nav-model'
import { OtherSessions } from '@/renderer/app/sidebar-sessions'
import { PENDING_READ, needsYouCountOf } from '@/renderer/pages/needs-you/readiness'
import type { NeedsYouCountView } from '@/renderer/pages/needs-you/readiness'
import { useNeedsYouItems, useNeedsYouReadiness } from '@/renderer/pages/needs-you/use-items'
import type { PipelineRow } from '@/types/shell'
import { useSessionMarks } from '@/renderer/session/marks'
import { selectedPipelineRowKey, useSidebarSelection } from '@/renderer/app/sidebar-selection'
import { shellPrefs, setRepoCollapsed } from '@/renderer/app/prefs'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId } from '@/utils/repos'

const LOAD_ERROR = "Couldn't load repositories. Restart port to try again."

export function SidebarRepos() {
  const repos = useIpcQuery('repos.list')
  const snapshot = useIpcQuery('board.snapshot')
  const sessions = useIpcQuery('session.list')
  const needsYou = useNeedsYouItems()
  const marks = useSessionMarks()
  const navigate = useNavigate()
  const selection = useSidebarSelection()
  const location = useLocation()
  const [collapsedRepos, setCollapsedRepos] = useState<ReadonlySet<string>>(() => new Set(shellPrefs().collapsedRepos))
  const queryClient = useQueryClient()
  const refresh = useActionMutation('board.refresh', {
    onResult: (fresh) => queryClient.setQueryData(ipcQueryOptions('board.snapshot').queryKey, fresh),
  })
  const { readiness, retry } = useReadiness(repoPillDependencies(snapshot), [() => refresh.request({})])
  const readyRepoIds = repos.data?.ok === true ? repos.data.repositories.filter((repo) => isReadyRepo(repo)).map((repo) => repo.id) : []
  const anyLinear = repos.data?.ok === true && repos.data.repositories.some((repo) => isReadyRepo(repo) && repo.config.tracker === 'linear')
  const linear = useIpcQuery('linear.status', undefined, { enabled: anyLinear })
  const counts = useNeedsYouReadiness(readyRepoIds, { withRepos: false })

  const searchRepo = (location.search as { readonly repo?: RepoId | null }).repo
  const activeScreen = activeRepoScreen(location.pathname, searchRepo)

  function toggle(repoId: string): void {
    const next = !collapsedRepos.has(repoId)
    setRepoCollapsed(repoId, next)
    setCollapsedRepos(new Set(next ? [...collapsedRepos, repoId] : [...collapsedRepos].filter((id) => id !== repoId)))
  }

  if (repos.status === 'pending') {
    return (
      <div className="flex flex-col gap-1 px-2">
        <Skeleton className="h-7 w-full" />
        <Skeleton className="h-7 w-full" />
      </div>
    )
  }
  if (repos.status === 'error' || !repos.data.ok) return <ErrorBanner message={LOAD_ERROR} className="mx-2" />
  if (repos.data.repositories.length === 0) {
    return <EmptyState icon={FolderGit2} message="No repositories yet." action={{ label: 'Add a repository', onClick: () => void navigate({ to: ROUTE_IDS.settings, search: { section: 'repositories' } }) }} className="px-2 py-2 text-left" />
  }

  const linearKey: LinearKeyState = linear.data === undefined ? 'unknown' : linear.data.source === null ? 'missing' : 'present'
  const model = pipelinesModel(repos.data.repositories, snapshot.data, readiness, needsYou, sessions.data ?? [], marks.data, linearKey)
  const selectedKey = selectedPipelineRowKey(model.repos, selection)
  const countViewOf = (row: PipelineRow): RepoCountView => {
    const view: NeedsYouCountView = needsYouCountOf({ readiness: counts.readiness, github: counts.githubOf(row.repoId) ?? PENDING_READ, count: row.ready ? row.needsYouCount : 0, held: row.ready && row.held !== null })
    return view.kind === 'error' ? { kind: 'error', copy: needsYouCountErrorCopy(view.reason) } : view
  }

  return (
    <div className="flex flex-col gap-1">
      {model.repos.map((row) => (
        <RepoGroup key={row.repoId} row={row} count={countViewOf(row)} collapsed={row.ready && collapsedRepos.has(row.repoId)} selectedKey={selectedKey} selection={selection} activeScreen={activeScreen} marks={marks.data} onToggle={() => toggle(row.repoId)} onRetry={retry} />
      ))}
      <OtherSessions sessions={model.otherSessions} marks={marks.data} selection={selection} />
    </div>
  )
}
