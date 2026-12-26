// Settings → Incidents — every anomaly port recorded, grouped by signature. Read-only: it reads the incident channels and writes nothing but the operator's own export.
import { useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { Download, RefreshCw, TriangleAlert } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { DataTable, TABLE_PAGE_SIZE } from '@/renderer/components/data-table'
import type { DataTableColumn } from '@/renderer/components/data-table'
import { EmptyState } from '@/renderer/components/empty-state'
import { ReadinessStates } from '@/renderer/components/readiness-states'
import { StatusPill } from '@/renderer/components/status-pill'
import { useListSelection } from '@/renderer/app/list-selection'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { formatAgoSince } from '@/renderer/lib/time'
import { IncidentPane } from '@/renderer/pages/settings/incidents/pane'
import { exportToast, groupRows, incidentsDependencies } from '@/renderer/pages/settings/incidents/model'
import type { IncidentGroupRow } from '@/types/incidents'
import {
  ALL_REPOSITORIES,
  BUCKET_MEANING,
  COLUMN_HEADER,
  EMPTY_UNFILTERED,
  emptyFilteredCopy,
  EXPORT_LABEL,
  footnotes,
  incidentCounts,
  INCIDENTS_EXPLAINER,
  REFRESH_LABEL,
  REPOSITORY_FILTER_LABEL,
  SHOW_ALL_ACTION,
} from '@/renderer/pages/settings/incidents/copy'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId } from '@/utils/repos'

function Ago({ iso, now }: { readonly iso: string; readonly now: Date }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="text-muted-foreground">{formatAgoSince(iso, now)}</span>
      </TooltipTrigger>
      <TooltipContent>{iso}</TooltipContent>
    </Tooltip>
  )
}

function columns(readAt: string): readonly DataTableColumn<IncidentGroupRow>[] {
  const now = new Date(readAt)
  return [
    { id: 'lastSeen', header: COLUMN_HEADER.lastSeen, width: 'w-24', cell: (row) => <Ago iso={row.lastAt} now={now} /> },
    { id: 'repository', header: COLUMN_HEADER.repository, width: 'w-28', wide: true, cell: (row) => row.repo },
    { id: 'bucket', header: COLUMN_HEADER.bucket, width: 'w-40', cell: (row) => <StatusPill status={row.tone} label={row.bucket} /> },
    { id: 'happened', header: COLUMN_HEADER.happened, width: null, cell: (row) => `${BUCKET_MEANING[row.bucketId].happened} ${BUCKET_MEANING[row.bucketId].did}`, cellClassName: () => 'text-muted-foreground' },
    { id: 'stage', header: COLUMN_HEADER.stage, width: 'w-24', wide: true, cell: (row) => row.stage },
    { id: 'count', header: COLUMN_HEADER.count, width: 'w-16', wide: true, cell: (row) => `×${String(row.count)}`, cellClassName: () => 'tabular-nums' },
    { id: 'tickets', header: COLUMN_HEADER.tickets, width: 'w-36', wide: true, cell: (row) => row.ticketsShort },
    { id: 'firstSeen', header: COLUMN_HEADER.firstSeen, width: 'w-24', wide: true, cell: (row) => <Ago iso={row.firstAt} now={now} /> },
  ]
}

export function IncidentsTab() {
  const search = useSearch({ from: ROUTE_IDS.settings })
  const navigate = useNavigate()
  const repoId = search.repo ?? null
  const [shown, setShown] = useState(TABLE_PAGE_SIZE)
  const [selected, setSelected] = useState<string | null>(null)
  const incidents = useIpcQuery('incidents.groups', { repoId })
  const repos = useIpcQuery('repos.list')
  const exportIncidents = useActionMutation('incidents.export', { toast: { result: exportToast } })
  const readyRepos = repos.data?.ok === true ? repos.data.repositories.filter(isReadyRepo) : []
  const repoName = readyRepos.find((repo) => repo.id === repoId)?.config.repo ?? repoId ?? ''
  const readAt = incidents.data?.readAt ?? ''
  const rows = incidents.data?.ok === true ? groupRows(incidents.data.groups) : []
  const selection = useListSelection(
    rows.map((row) => row.signature),
    { value: selected, onChange: setSelected },
  )
  const selectedRow = rows.find((row) => row.signature === selection.selectedKey) ?? null

  function setRepo(next: RepoId | null): void {
    setShown(TABLE_PAGE_SIZE)
    setSelected(null)
    void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'incidents', repo: next }, replace: true })
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-1.5">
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
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
            {incidents.data?.ok === true ? (
              <span title={`${incidentCounts(rows.length, rows.reduce((total, row) => total + row.count, 0))} · ${INCIDENTS_EXPLAINER}`} className="min-w-40 flex-1 truncate text-small text-muted-foreground">
                {incidentCounts(rows.length, rows.reduce((total, row) => total + row.count, 0))} · {INCIDENTS_EXPLAINER}
              </span>
            ) : null}
            <Button variant="ghost" size="small" className="shrink-0" onClick={() => exportIncidents.request({ repoId })} disabled={exportIncidents.pending}>
              <Download aria-hidden="true" className="size-3.5" />
              {EXPORT_LABEL}
            </Button>
            <Button variant="ghost" size="small" className="shrink-0" onClick={() => void incidents.refetch()} disabled={incidents.isFetching}>
              <RefreshCw aria-hidden="true" className={incidents.isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} />
              {REFRESH_LABEL}
            </Button>
          </div>
        </div>
        <ReadinessStates
          key={repoId ?? 'all'}
          deps={incidentsDependencies(incidents, repos)}
          retries={[incidents.refetch, repos.refetch]}
          isEmpty={incidents.data?.ok === true && rows.length === 0}
          empty={
            <div className="p-4">
              {repoId === null ? (
                <EmptyState icon={TriangleAlert} message={EMPTY_UNFILTERED} className="py-6" data-slot="incidents-empty" />
              ) : (
                <EmptyState icon={TriangleAlert} message={emptyFilteredCopy(repoName)} action={{ label: SHOW_ALL_ACTION, onClick: () => setRepo(null) }} className="py-6" data-slot="incidents-empty" />
              )}
            </div>
          }
        >
          {incidents.data?.ok !== true ? null : (
            <DataTable
              columns={columns(readAt)}
              rows={rows.slice(0, shown)}
              rowKey={(row) => row.signature}
              selection={selection}
              selectedKey={selection.selectedKey}
              compact={selectedRow !== null}
              rowSlot="incident-group"
              remaining={rows.length - shown}
              onLoadMore={() => setShown(shown + TABLE_PAGE_SIZE)}
              footnotes={footnotes(incidents.data.malformed, incidents.data.pruned)}
            />
          )}
        </ReadinessStates>
      </div>
      {selectedRow === null ? null : <IncidentPane row={selectedRow} repoId={repoId} readAt={readAt} onClose={() => selection.clear()} />}
    </div>
  )
}
