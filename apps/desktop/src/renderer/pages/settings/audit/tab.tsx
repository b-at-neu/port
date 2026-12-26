// Settings → Audit log — every write port made to GitHub, newest first. Read-only: it reads `audit:list` and writes nothing.
import { useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { RefreshCw, ScrollText, X } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { DataTable, TABLE_PAGE_SIZE } from '@/renderer/components/data-table'
import type { DataTableColumn } from '@/renderer/components/data-table'
import { EmptyState } from '@/renderer/components/empty-state'
import { ReadinessStates } from '@/renderer/components/readiness-states'
import { StatusPill } from '@/renderer/components/status-pill'
import { useListSelection } from '@/renderer/app/list-selection'
import { useIpcQuery } from '@/renderer/data/query'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { formatAgoSince } from '@/renderer/lib/time'
import { AuditPane } from '@/renderer/pages/settings/audit/pane'
import { auditDependencies, auditRows, matchesResult, RESULT_FILTERS, shortRepo } from '@/renderer/pages/settings/audit/model'
import type { ResultFilter } from '@/renderer/pages/settings/audit/model'
import {
  ALL_REPOSITORIES,
  COLUMN_HEADER,
  EMPTY_UNFILTERED,
  emptyFilteredCopy,
  footnotes,
  NO_VALUE,
  REFRESH_LABEL,
  REMOVE_TICKET_FILTER,
  REPOSITORY_FILTER_LABEL,
  RESULT_FILTER_LABEL,
  RESULT_FILTER_LABELS,
  SHOW_ALL_ACTION,
  targetLabel,
  writesCount,
} from '@/renderer/pages/settings/audit/copy'
import type { AuditRowView } from '@/types/writes'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId } from '@/utils/repos'

function columns(readAt: string): readonly DataTableColumn<AuditRowView>[] {
  const now = new Date(readAt)
  return [
    {
      id: 'time',
      header: COLUMN_HEADER.time,
      width: 'w-24',
      cell: (row) => (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="text-muted-foreground">{formatAgoSince(row.at, now)}</span>
          </TooltipTrigger>
          <TooltipContent>{row.at}</TooltipContent>
        </Tooltip>
      ),
    },
    { id: 'repository', header: COLUMN_HEADER.repository, width: 'w-28', wide: true, cell: (row) => shortRepo(row.repo) },
    { id: 'ticket', header: COLUMN_HEADER.ticket, width: 'w-20', cell: (row) => row.ticket ?? NO_VALUE, cellClassName: () => 'tabular-nums' },
    { id: 'action', header: COLUMN_HEADER.action, width: 'w-48', cell: (row) => row.action, cellClassName: () => 'font-mono text-meta' },
    { id: 'target', header: COLUMN_HEADER.target, width: 'w-28', wide: true, cell: (row) => targetLabel(row.target) },
    { id: 'result', header: COLUMN_HEADER.result, width: 'w-36', cell: (row) => <StatusPill status={row.outcome.tone} label={row.outcome.label} /> },
    { id: 'detail', header: COLUMN_HEADER.detail, width: null, wide: true, cell: (row) => row.detail ?? NO_VALUE, cellClassName: (row) => (row.outcome.tone === 'danger' ? 'text-danger' : 'text-muted-foreground') },
  ]
}

export function AuditTab() {
  const search = useSearch({ from: ROUTE_IDS.settings })
  const navigate = useNavigate()
  const repoId = search.repo ?? null
  const number = search.number ?? null
  const [result, setResult] = useState<ResultFilter>('all')
  const [shown, setShown] = useState(TABLE_PAGE_SIZE)
  const [selected, setSelected] = useState<string | null>(null)
  const audit = useIpcQuery('audit.list', { repoId, number })
  const repos = useIpcQuery('repos.list')
  const readyRepos = repos.data?.ok === true ? repos.data.repositories.filter(isReadyRepo) : []
  const repoName = readyRepos.find((repo) => repo.id === repoId)?.config.repo ?? repoId ?? ''
  const readAt = audit.data?.readAt ?? ''
  const allRows = audit.data?.ok === true ? auditRows(audit.data.entries) : []
  const rows = allRows.filter((row) => matchesResult(row, result))
  const selection = useListSelection(
    rows.map((row) => row.key),
    { value: selected, onChange: setSelected },
  )
  const selectedRow = rows.find((row) => row.key === selection.selectedKey) ?? null
  const filtered = repoId !== null || result !== 'all'

  function setFilters(next: { readonly repo: RepoId | null; readonly number: number | null }, nextResult: ResultFilter = result): void {
    setResult(nextResult)
    setShown(TABLE_PAGE_SIZE)
    void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'audit', ...next }, replace: true })
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-1.5">
          <Select value={repoId ?? 'all'} onValueChange={(value) => setFilters({ repo: value === 'all' ? null : (value as RepoId), number: null })}>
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
          {number !== null ? (
            <Button variant="outline" size="small" aria-label={REMOVE_TICKET_FILTER} onClick={() => setFilters({ repo: repoId, number: null })}>
              #{number}
              <X aria-hidden="true" className="size-3.5" />
            </Button>
          ) : null}
          <Select value={result} onValueChange={(value) => setFilters({ repo: repoId, number }, value as ResultFilter)}>
            <SelectTrigger className="w-40" aria-label={RESULT_FILTER_LABEL}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RESULT_FILTERS.map((id) => (
                <SelectItem key={id} value={id}>
                  {RESULT_FILTER_LABELS[id]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {audit.data?.ok === true ? <span className="text-small text-muted-foreground">{writesCount(Math.min(shown, rows.length), rows.length)}</span> : null}
            <Button variant="ghost" size="small" onClick={() => void audit.refetch()} disabled={audit.isFetching}>
              <RefreshCw aria-hidden="true" className={audit.isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} />
              {REFRESH_LABEL}
            </Button>
          </div>
        </div>
        <ReadinessStates
          key={`${repoId ?? 'all'}:${number === null ? '' : String(number)}:${result}`}
          deps={auditDependencies(audit, repos)}
          retries={[audit.refetch, repos.refetch]}
          isEmpty={audit.data?.ok === true && rows.length === 0}
          empty={
            <div className="p-4">
              {filtered ? (
                <EmptyState icon={ScrollText} message={emptyFilteredCopy(repoName === '' ? ALL_REPOSITORIES.toLowerCase() : repoName, number)} action={{ label: SHOW_ALL_ACTION, onClick: () => setFilters({ repo: null, number: null }, 'all') }} className="py-6" data-slot="audit-empty" />
              ) : (
                <EmptyState icon={ScrollText} message={EMPTY_UNFILTERED} className="py-6" data-slot="audit-empty" />
              )}
            </div>
          }
        >
          {audit.data?.ok !== true ? null : (
            <DataTable
              columns={columns(readAt)}
              rows={rows.slice(0, shown)}
              rowKey={(row) => row.key}
              selection={selection}
              selectedKey={selection.selectedKey}
              compact={selectedRow !== null}
              rowSlot="audit-row"
              remaining={rows.length - shown}
              onLoadMore={() => setShown(shown + TABLE_PAGE_SIZE)}
              footnotes={footnotes(audit.data.malformed, audit.data.previousPath, audit.data.entries.length)}
            />
          )}
        </ReadinessStates>
      </div>
      {selectedRow === null ? null : <AuditPane row={selectedRow} readAt={readAt} onClose={() => selection.clear()} />}
    </div>
  )
}
