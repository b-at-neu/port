// Settings → Denials — every denial the ledger holds, one row per (repository, rule). Read-only: it writes nothing.
import { useState } from 'react'
import { RefreshCw, ShieldAlert } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { EmptyState } from '@/renderer/components/empty-state'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { PageStates } from '@/renderer/components/page'
import { pageState } from '@/renderer/components/page-state'
import { SettingsCard } from '@/renderer/components/settings-card'
import { useListSelection } from '@/renderer/app/list-selection'
import { useIpcQuery } from '@/renderer/data/query'
import { WIDE_CARD } from '@/renderer/lib/layout'
import { formatAgoSince } from '@/renderer/lib/time'
import { DenialPane } from '@/renderer/pages/settings/denials/pane'
import { denialRows, notice, repoOptions, ticketRef } from '@/renderer/pages/settings/denials/model'
import {
  ALL_REPOSITORIES,
  DENIALS_DESCRIPTION,
  DENIALS_TITLE,
  emptyFilteredCopy,
  EMPTY_UNFILTERED,
  INVOKE_ERROR,
  NO_COMMAND,
  REFRESH_LABEL,
  REPOSITORY_FILTER_LABEL,
  RESET_FOOTNOTE,
  SHOW_ALL_ACTION,
  SORT_FILTER_LABEL,
  SORT_LABEL,
  unreadableCopy,
} from '@/renderer/pages/settings/denials/copy'
import type { DenialLedgerRead, DenialRowView, DenialSort } from '@/types/denial-ledger'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId } from '@/utils/repos'

const SORTS: readonly DenialSort[] = ['lastSeen', 'count']

export function DenialsTab() {
  const [repoId, setRepoId] = useState<RepoId | null>(null)
  const [sort, setSort] = useState<DenialSort>('lastSeen')
  const [selected, setSelected] = useState<string | null>(null)
  const ledger = useIpcQuery('denials.list')
  const repos = useIpcQuery('repos.list')
  const readyRepos = repos.data?.ok === true ? repos.data.repositories.filter(isReadyRepo) : []
  const names = new Map(readyRepos.map((repo) => [repo.id, repo.config.repo]))
  const options = ledger.data === undefined ? [] : repoOptions(readyRepos, ledger.data)
  const rows = ledger.data === undefined ? [] : denialRows(ledger.data, { repoId, sort, names })
  const selection = useListSelection(
    rows.map((row) => row.key),
    { value: selected, onChange: setSelected },
  )
  const selectedRow = rows.find((row) => row.key === selection.selectedKey) ?? null
  const repoName = options.find((option) => option.repoId === repoId)?.label ?? repoId ?? ''

  const actions = (
    <>
      <Select value={repoId ?? 'all'} onValueChange={(value) => setRepoId(value === 'all' ? null : (value as RepoId))}>
        <SelectTrigger className="w-48" aria-label={REPOSITORY_FILTER_LABEL}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{ALL_REPOSITORIES}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.repoId} value={option.repoId}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={sort} onValueChange={(value) => setSort(value as DenialSort)}>
        <SelectTrigger className="w-36" aria-label={SORT_FILTER_LABEL}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SORTS.map((id) => (
            <SelectItem key={id} value={id}>
              {SORT_LABEL[id]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant="ghost" size="small" onClick={() => void ledger.refetch()} disabled={ledger.isFetching}>
        <RefreshCw aria-hidden="true" className={ledger.isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} />
        {REFRESH_LABEL}
      </Button>
    </>
  )

  return (
    <SettingsCard title={DENIALS_TITLE} description={DENIALS_DESCRIPTION} className={WIDE_CARD} actions={actions}>
      <PageStates
        state={pageState({ data: ledger.data, status: ledger.status }, () => rows.length === 0)}
        errorMessage={INVOKE_ERROR}
        onRetry={() => void ledger.refetch()}
        empty={
          <div className="flex flex-col">
            {ledger.data === undefined ? null : <LedgerNotice read={ledger.data} />}
            {repoId === null ? (
              <EmptyState icon={ShieldAlert} message={EMPTY_UNFILTERED} className="py-6" data-slot="denials-empty" />
            ) : (
              <EmptyState icon={ShieldAlert} message={emptyFilteredCopy(repoName)} action={{ label: SHOW_ALL_ACTION, onClick: () => setRepoId(null) }} className="py-6" data-slot="denials-empty" />
            )}
          </div>
        }
      >
        {ledger.data === undefined ? null : (
          <div className="flex flex-col">
            <LedgerNotice read={ledger.data} />
            <div className="flex" {...selection.surfaceProps()}>
              <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
                {rows.map((row) => (
                  <DenialRow key={row.key} row={row} showRepo={repoId === null} now={new Date()} rowProps={selection.rowProps(row.key)} />
                ))}
              </div>
              {selectedRow === null ? null : <DenialPane row={selectedRow} now={new Date()} onClose={() => selection.clear()} />}
            </div>
          </div>
        )}
      </PageStates>
    </SettingsCard>
  )
}

function LedgerNotice({ read }: { readonly read: DenialLedgerRead }) {
  const current = notice(read)
  if (current === null) return null
  if (current.kind === 'error') return <ErrorBanner message={unreadableCopy(current.message)} />
  return <p className="py-1 text-meta text-muted-foreground">{RESET_FOOTNOTE}</p>
}

function Timed({ iso, now, className }: { readonly iso: string; readonly now: Date; readonly className: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className={`shrink-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}>
          {formatAgoSince(iso, now)}
        </span>
      </TooltipTrigger>
      <TooltipContent>{iso}</TooltipContent>
    </Tooltip>
  )
}

function Truncated({ text, className }: { readonly text: string; readonly className: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className={`truncate rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}>
          {text}
        </span>
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  )
}

function DenialRow({ row, showRepo, now, rowProps }: { readonly row: DenialRowView; readonly showRepo: boolean; readonly now: Date; readonly rowProps: ReturnType<ReturnType<typeof useListSelection>['rowProps']> }) {
  const { entry } = row
  return (
    <div data-slot="denial-row" role="button" {...rowProps} className={`flex h-9 cursor-pointer items-center gap-3 px-2 ${rowProps.className}`}>
      <Timed iso={entry.lastSeenAt} now={now} className="w-16 text-meta text-muted-foreground" />
      {showRepo ? <span className="w-36 shrink-0 truncate text-meta text-muted-foreground">{row.repoName}</span> : null}
      <Truncated text={entry.rule} className="w-56 shrink-0 font-mono text-meta" />
      <span className="w-12 shrink-0 text-small tabular-nums">×{entry.count}</span>
      <span className="w-16 shrink-0 text-meta text-muted-foreground">{entry.toolName}</span>
      <Truncated text={entry.inputSummary === '' ? NO_COMMAND : entry.inputSummary} className="min-w-0 flex-1 font-mono text-meta" />
      <span className="w-28 shrink-0 truncate text-meta text-muted-foreground">
        {entry.agent} · {ticketRef(entry.agent, entry.number)}
      </span>
      <Timed iso={entry.firstSeenAt} now={now} className="w-16 text-meta text-muted-foreground" />
    </div>
  )
}
