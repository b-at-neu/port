// The adopt screen for a repository that isn't port-managed yet. Every other repository lives in its Settings › Repositories entry.
import { Navigate, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { FolderGit2 } from 'lucide-react'
import { EmptyState } from '@/renderer/components/empty-state'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { Page } from '@/renderer/components/page'
import { ScreenHeader } from '@/renderer/components/screen-header'
import { useIpcQuery } from '@/renderer/data/query'
import { ROUTE_IDS } from '@/renderer/app/routes'
import type { RepoId } from '@/utils/repos'
import { NOT_REGISTERED, OPEN_REPOSITORIES, REPO_INVOKE_ERROR } from '@/renderer/pages/repositories/copy'
import { registryFailureCopy, repoLookup, repoName } from '@/renderer/pages/repositories/model'
import { AdoptPage } from '@/renderer/pages/repositories/adopt/page'

export function RepoScreen() {
  const { repoId } = useParams({ from: ROUTE_IDS.settingsRepo })
  const search = useSearch({ from: ROUTE_IDS.settingsRepo })
  const navigate = useNavigate()
  const reposQuery = useIpcQuery('repos.list')
  const lookup = repoLookup(reposQuery, repoId)
  const entry = lookup.entry
  const name = entry === null ? repoId : repoName(entry)

  const header =
    entry === null ? (
      <ScreenHeader>Settings › Repositories</ScreenHeader>
    ) : (
      <ScreenHeader>
        <div className="flex min-w-0 items-center gap-1">
          <button type="button" onClick={() => void navigate({ to: ROUTE_IDS.settings, search: { section: 'general' } })} className="text-muted-foreground hover:underline">
            Settings
          </button>
          <span className="text-muted-foreground">›</span>
          <button type="button" onClick={() => void navigate({ to: ROUTE_IDS.settings, search: { section: 'repositories' } })} className="text-muted-foreground hover:underline">
            Repositories
          </button>
          <span className="text-muted-foreground">›</span>
          <span title={name} className="min-w-0 truncate">{name}</span>
        </div>
      </ScreenHeader>
    )

  if (entry !== null && !('problem' in entry && entry.problem.kind === 'not-port-managed')) {
    return <Navigate to={ROUTE_IDS.settings} search={{ section: 'repositories', repo: repoId as RepoId }} replace />
  }

  return (
    <Page
      header={header}
      variant="list"
      state={lookup.state}
      errorMessage={REPO_INVOKE_ERROR}
      onRetry={() => void reposQuery.refetch()}
      empty={<EmptyState icon={FolderGit2} message={NOT_REGISTERED} action={{ label: OPEN_REPOSITORIES, onClick: () => void navigate({ to: ROUTE_IDS.settings, search: { section: 'repositories' } }) }} className="p-6" />}
    >
      {lookup.failure !== null ? <ErrorBanner message={registryFailureCopy(lookup.failure)} className="m-4" /> : null}
      {entry !== null && 'problem' in entry && entry.problem.kind === 'not-port-managed' ? <AdoptPage problem={entry.problem} name={name} repoId={repoId as RepoId} team={search.team ?? null} /> : null}
    </Page>
  )
}
