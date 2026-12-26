// Settings → Logs → Worktrees — every repository's worktrees with the ticket and session each belongs to, and the one place to remove them.
import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { FolderGit2, RefreshCw } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Button } from '@/renderer/components/ui/button'
import { DataTable, TABLE_PAGE_SIZE } from '@/renderer/components/data-table'
import { EmptyState } from '@/renderer/components/empty-state'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { optionalDependency, queryDependency, snapshotDependency } from '@/renderer/components/readiness'
import { ReadinessStates } from '@/renderer/components/readiness-states'
import { useListSelection } from '@/renderer/app/list-selection'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useDiscardLeftover } from '@/renderer/actions/leftover/use-discard-leftover'
import { ipcQueryOptions, useIpcQuery } from '@/renderer/data/query'
import { blockingLeftoverPaths } from '@/renderer/pipeline/dispatch-failures'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { worktreeColumns } from '@/renderer/pages/settings/worktrees/columns'
import { forcedConfirm, forcedPending, forcedToast, purgeConfirm, purgePending, purgeToast, reclaimConfirm, reclaimPending, reclaimToast } from '@/renderer/pages/settings/worktrees/model'
import { WorktreePane } from '@/renderer/pages/settings/worktrees/pane'
import { finishedCount, reportFailures, reportWarnings, ticketTitles, worktreeRows } from '@/renderer/pages/settings/worktrees/rows'
import type { RepoReport, WorktreeRowView } from '@/renderer/pages/settings/worktrees/rows'
import {
  ALL_REPOSITORIES,
  emptyFilteredCopy,
  EMPTY_UNFILTERED,
  githubWarningCopy,
  porcelainWarningCopy,
  readFailedCopy,
  REFRESH_LABEL,
  removeFinishedLabel,
  REPOSITORY_FILTER_LABEL,
  SHOW_ALL_ACTION,
  WORKTREES_EXPLAINER,
} from '@/renderer/pages/settings/worktrees/copy'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId } from '@/utils/repos'

export function WorktreesTab() {
  const search = useSearch({ from: ROUTE_IDS.settings })
  const navigate = useNavigate()
  const repoId = search.repo ?? null
  const [shown, setShown] = useState(TABLE_PAGE_SIZE)
  const [selected, setSelected] = useState<string | null>(null)
  const repos = useIpcQuery('repos.list')
  const snapshot = useIpcQuery('board.snapshot')
  const sessions = useIpcQuery('session.list')
  const readyRepos = repos.data?.ok === true ? repos.data.repositories.filter(isReadyRepo) : []
  const scoped = repoId === null ? readyRepos : readyRepos.filter((repo) => repo.id === repoId)
  const queries = useQueries({
    queries: scoped.map((repo) => {
      const lastSuccessAt = snapshot.data?.health.find((h) => h.repoId === repo.id)?.worktrees.lastSuccessAt ?? null
      return ipcQueryOptions('worktrees.report', { id: repo.id }, [lastSuccessAt])
    }),
  })
  const reports: readonly RepoReport[] = scoped.map((repo, index) => ({ repoId: repo.id, repoName: repo.config.repo, report: queries[index]?.data }))
  const repoName = readyRepos.find((repo) => repo.id === repoId)?.config.repo ?? repoId ?? ''
  const now = new Date()

  const blockers = snapshot.data === undefined ? new Set<string>() : blockingLeftoverPaths(snapshot.data)
  const rows = worktreeRows(reports, sessions.data ?? [], ticketTitles(snapshot.data), blockers)
  const selection = useListSelection(rows.map((row) => row.key), { value: selected, onChange: setSelected })
  const selectedRow = rows.find((row) => row.key === selection.selectedKey) ?? null
  const total = rows.length
  const finished = repoId === null ? 0 : finishedCount(rows)
  const loading = queries.some((query) => query.isFetching)

  function worktreesOf(id: RepoId) {
    const report = reports.find((entry) => entry.repoId === id)?.report
    return report?.ok === true ? report.worktrees : []
  }

  const reclaim = useActionMutation('worktrees.reclaim', {
    confirm: (input) => reclaimConfirm(worktreesOf(input.id), input.issue),
    toast: { pending: (input) => reclaimPending(worktreesOf(input.id), input.issue), result: (result) => reclaimToast(result) },
    invalidates: ['worktrees.report', 'board.snapshot'],
    onResult: () => selection.clear(),
  })
  const forced = useActionMutation('worktrees.reclaim', {
    confirm: (input) => forcedConfirm(worktreesOf(input.id), input.force),
    toast: { pending: (input) => forcedPending(input.force), result: (result, input) => forcedToast(input.force, result) },
    invalidates: ['worktrees.report', 'board.snapshot'],
    onResult: () => selection.clear(),
  })
  const purge = useActionMutation('worktrees.purge', {
    confirm: (input) => purgeConfirm(input.path),
    toast: { pending: (input) => purgePending(input.path), result: (result) => purgeToast(result) },
    invalidates: ['worktrees.report', 'board.snapshot'],
    onResult: () => selection.clear(),
  })

  const discardLeftover = useDiscardLeftover((path) => {
    const row = rows.find((candidate) => candidate.path === path)
    if (row === undefined) return path
    return row.number === null ? row.name : `#${String(row.number)}`
  })

  function setRepo(next: RepoId | null): void {
    setShown(TABLE_PAGE_SIZE)
    setSelected(null)
    void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'worktrees', repo: next }, replace: true })
  }

  function remove(row: WorktreeRowView): void {
    const { removal } = row
    if (removal.kind === 'reclaim') reclaim.request({ id: row.repoId, issue: removal.issue, force: null })
    else if (removal.kind === 'forced') forced.request({ id: row.repoId, issue: null, force: { path: row.path, ...removal.flags } })
    else if (removal.kind === 'purge') purge.request({ id: row.repoId, path: row.path })
    else if (removal.kind === 'discard-leftover') discardLeftover.request({ id: row.repoId, path: row.path })
  }

  function openIncidents(row: WorktreeRowView): void {
    void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'incidents', repo: row.repoId } })
  }

  function refresh(): void {
    void snapshot.refetch()
    void sessions.refetch()
    for (const query of queries) void query.refetch()
  }

  const failures = reportFailures(reports)
  const warnings = reportWarnings(reports)
  const footnotes = warnings.map((warning) => (warning.kind === 'github' ? githubWarningCopy(warning.repoName) : porcelainWarningCopy(warning.repoName)))

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-1.5">
          <span title={WORKTREES_EXPLAINER} className="min-w-40 flex-1 truncate text-small text-muted-foreground">{WORKTREES_EXPLAINER}</span>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <Select value={repoId ?? 'all'} onValueChange={(value) => setRepo(value === 'all' ? null : (value as RepoId))}>
              <SelectTrigger className="w-48" aria-label={REPOSITORY_FILTER_LABEL}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{ALL_REPOSITORIES}</SelectItem>
                {readyRepos.map((repo) => (
                  <SelectItem key={repo.id} value={repo.id}>
                    {repo.config.repo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {finished > 0 && repoId !== null ? (
              <Button variant="outline" size="small" onClick={() => reclaim.request({ id: repoId, issue: null, force: null })}>
                {removeFinishedLabel(finished)}
              </Button>
            ) : null}
            <Button variant="ghost" size="small" onClick={refresh} disabled={loading}>
              <RefreshCw aria-hidden="true" className={loading ? 'size-3.5 animate-spin' : 'size-3.5'} />
              {REFRESH_LABEL}
            </Button>
          </div>
        </div>
        {failures.map((entry) => (
          <ErrorBanner key={entry.repoName} message={readFailedCopy(entry.repoName, entry.failure)} className="m-4 mb-0" />
        ))}
        <ReadinessStates
          key={repoId ?? 'all'}
          deps={[optionalDependency(repos), snapshotDependency(snapshot), optionalDependency(sessions), ...queries.map((query) => queryDependency(query))]}
          retries={[repos.refetch, snapshot.refetch, sessions.refetch, ...queries.map((query) => query.refetch)]}
          isEmpty={total === 0}
          empty={
            <div className="p-4">
              {repoId === null ? (
                <EmptyState icon={FolderGit2} message={EMPTY_UNFILTERED} className="py-6" data-slot="worktrees-empty" />
              ) : (
                <EmptyState icon={FolderGit2} message={emptyFilteredCopy(repoName)} action={{ label: SHOW_ALL_ACTION, onClick: () => setRepo(null) }} className="py-6" data-slot="worktrees-empty" />
              )}
            </div>
          }
        >
          <DataTable columns={worktreeColumns()} rows={rows.slice(0, shown)} rowKey={(row) => row.key} selection={selection} selectedKey={selection.selectedKey} compact={selectedRow !== null} rowSlot="worktree-row" remaining={total - shown} onLoadMore={() => setShown(shown + TABLE_PAGE_SIZE)} footnotes={footnotes} />
        </ReadinessStates>
      </div>
      {selectedRow === null ? null : <WorktreePane row={selectedRow} now={now} onClose={() => selection.clear()} onRemove={() => remove(selectedRow)} onOpenIncidents={() => openIncidents(selectedRow)} />}
      {reclaim.confirmDialog}
      {forced.confirmDialog}
      {purge.confirmDialog}
      {discardLeftover.confirmDialog}
    </div>
  )
}
