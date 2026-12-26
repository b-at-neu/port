// The Releases screen — the repository's upcoming release with the one action its phase allows, then every published release. No `useEffect`: the 60s watch is a query `refetchInterval`.
import { useQueries } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { RefreshCw, Tag } from 'lucide-react'
import { OPEN_REPOSITORIES, releasesNotReadyCopy, unknownRepoCopy } from '@/renderer/lib/copy'
import { Button } from '@/renderer/components/ui/button'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { EmptyState } from '@/renderer/components/empty-state'
import { ReadinessStates } from '@/renderer/components/readiness-states'
import { Screen, ScreenBody } from '@/renderer/components/screen'
import { ScreenHeader } from '@/renderer/components/screen-header'
import { ipcQueryOptions, useIpcQuery } from '@/renderer/data/query'
import { formatAgoSince } from '@/renderer/lib/time'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { useListSelection } from '@/renderer/app/list-selection'
import type { ReleaseGroupView } from '@/types/release'
import { ReleaseGroup, releaseKey } from '@/renderer/pages/releases/release-group'
import { ReleasePane } from '@/renderer/pages/releases/release-pane'
import { refetchIntervalFor, releasesBody, releasesDependencies, staleSinceAt } from '@/renderer/pages/releases/model'
import { NO_REPOSITORIES, REFRESH_LABEL, RELEASES_TITLE, currentVersionCopy } from '@/renderer/pages/releases/copy'

const SKELETON_ROWS = [0, 1, 2, 3]

export function ReleasesScreen() {
  const reposQuery = useIpcQuery('repos.list')
  const navigate = useNavigate()
  const now = new Date()

  const scopedRepo = useSearch({ from: ROUTE_IDS.releases }).repo ?? null
  const body = reposQuery.data?.ok === true ? releasesBody(reposQuery.data.repositories, scopedRepo) : null
  const readyRepos = body?.kind === 'repo' ? [body.repo] : []
  const queries = useQueries({
    queries: readyRepos.map((repo) => ({ ...ipcQueryOptions('release.status', { repoId: repo.id }), refetchInterval: refetchIntervalFor })),
  })
  const likes = queries.map((query) => ({ status: query.status, data: query.data, isError: query.isError, errorMessage: query.error?.message ?? null, dataUpdatedAt: query.dataUpdatedAt }))
  const groups: ReleaseGroupView[] = readyRepos.flatMap((repo, index) => {
    const data = likes[index]?.data
    return data?.ok === true ? [{ repoId: repo.id, repo: repo.repo, status: data.status }] : []
  })
  const releaseQuery = readyRepos[0] === undefined || likes[0] === undefined ? null : { repo: readyRepos[0].repo, query: likes[0] }

  const releaseKeys = groups.flatMap((group) => group.status.releases.map((release) => releaseKey(group.repoId, release.tagName)))
  const selection = useListSelection(releaseKeys)
  const selected = groups.flatMap((group) => group.status.releases.filter((release) => releaseKey(group.repoId, release.tagName) === selection.selectedKey).map((release) => ({ release, repoId: group.repoId })))[0] ?? null

  function refreshAll(): void {
    for (const query of queries) void query.refetch()
  }

  const stale = staleSinceAt(likes)
  const isFetching = queries.some((query) => query.isFetching)
  const openRepositories = { label: OPEN_REPOSITORIES, onClick: () => void navigate({ to: ROUTE_IDS.settings, search: { section: 'repositories' } }) }
  const group = groups[0]
  const currentVersion = group !== undefined ? currentVersionCopy(group.status.currentVersion) : null

  return (
    <Screen
      onMouseDown={selection.surfaceProps().onMouseDown}
      header={
        <ScreenHeader className="h-auto min-h-11 flex-wrap justify-between gap-x-3 gap-y-1 py-1">
          <span>
            {RELEASES_TITLE}
            {currentVersion !== null ? <span className="ml-2 text-meta font-normal tabular-nums text-muted-foreground">{currentVersion}</span> : null}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {stale !== null ? <span className="text-meta font-normal text-attention-dot">Updated {formatAgoSince(new Date(stale).toISOString(), now)}</span> : null}
            <Button variant="ghost" size="small" onClick={refreshAll} disabled={isFetching}>
              <RefreshCw aria-hidden="true" className={isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} />
              {REFRESH_LABEL}
            </Button>
          </div>
        </ScreenHeader>
      }
    >
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ScreenBody variant="list" className="min-w-0 flex-1">
          <ReadinessStates
            key={scopedRepo ?? 'none'}
            variant="list"
            deps={releasesDependencies(reposQuery, releaseQuery)}
            retries={[reposQuery.refetch, ...queries.map((query) => query.refetch)]}
            isEmpty={body !== null && body.kind !== 'repo'}
            loading={
              <div className="flex flex-col gap-1 px-4 py-2">
                {SKELETON_ROWS.map((row) => (
                  <Skeleton key={row} className="h-9 w-full" />
                ))}
              </div>
            }
            empty={
              body?.kind === 'unknown-repo' ? (
                <EmptyState icon={Tag} message={unknownRepoCopy(body.repoId)} action={openRepositories} className="px-4 py-6" />
              ) : body?.kind === 'not-ready' ? (
                <EmptyState icon={Tag} message={releasesNotReadyCopy(body.label)} action={openRepositories} className="px-4 py-6" />
              ) : (
                <EmptyState icon={Tag} message={NO_REPOSITORIES} action={openRepositories} className="px-4 py-6" />
              )
            }
          >
            {group !== undefined ? <ReleaseGroup group={group} now={now} rowProps={(key) => selection.rowProps(key)} /> : null}
          </ReadinessStates>
        </ScreenBody>
        {selected !== null ? <ReleasePane release={selected.release} repoId={selected.repoId} now={now} onClose={() => selection.clear()} /> : null}
      </div>
    </Screen>
  )
}
