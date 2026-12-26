// Settings → Logs → Denials — what a stage session was not allowed to do: counted per rule from the ledger, or per command and actor from each repository's guard log. Read-only.
import { useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { RefreshCw, ShieldAlert } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Button } from '@/renderer/components/ui/button'
import { DataTable, TABLE_PAGE_SIZE } from '@/renderer/components/data-table'
import { EmptyState } from '@/renderer/components/empty-state'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { optionalDependency } from '@/renderer/components/readiness'
import { ReadinessStates } from '@/renderer/components/readiness-states'
import { useListSelection } from '@/renderer/app/list-selection'
import { useIpcQuery } from '@/renderer/data/query'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { actorColumns, commandColumns, ruleColumns } from '@/renderer/pages/settings/denials/columns'
import { ActorDetailPane, ShapeDetailPane } from '@/renderer/pages/settings/denials/group-pane'
import { DenialPane } from '@/renderer/pages/settings/denials/pane'
import { actorRows, commandRows, denialRows, notice, presentInspections, readFailures, repoInspections, repoOptions, ruleDependencies, snapshotDependencies } from '@/renderer/pages/settings/denials/model'
import {
  ALL_REPOSITORIES,
  attributionLineCopy,
  cappedLineCopy,
  DENIALS_EXPLAINER,
  emptyFilteredCopy,
  EMPTY_LOG,
  EMPTY_UNFILTERED,
  GROUP_FILTER_LABEL,
  GROUP_LABEL,
  readFailedCopy,
  REFRESH_LABEL,
  REPOSITORY_FILTER_LABEL,
  RESET_FOOTNOTE,
  SHOW_ALL_ACTION,
  SORT_FILTER_LABEL,
  SORT_LABEL,
  unreadableCopy,
} from '@/renderer/pages/settings/denials/copy'
import type { ActorRowView, ShapeRowView } from '@/renderer/pages/settings/denials/model'
import type { DenialGroup, DenialRowView, DenialSort } from '@/types/denial-ledger'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId } from '@/utils/repos'

const GROUPS: readonly DenialGroup[] = ['rule', 'command', 'actor']
const SORTS: readonly DenialSort[] = ['count', 'lastSeen']

interface SelectedPaneProps {
  readonly group: DenialGroup
  readonly selectedKey: string
  readonly rule: readonly DenialRowView[]
  readonly command: readonly ShapeRowView[]
  readonly actor: readonly ActorRowView[]
  readonly now: Date
  readonly onClose: () => void
}

function SelectedPane({ group, selectedKey, rule, command, actor, now, onClose }: SelectedPaneProps) {
  const ruleRow = rule.find((row) => row.key === selectedKey)
  const commandRow = command.find((row) => row.key === selectedKey)
  const actorRow = actor.find((row) => row.key === selectedKey)
  if (group === 'rule' && ruleRow !== undefined) return <DenialPane row={ruleRow} now={now} onClose={onClose} />
  if (group === 'command' && commandRow !== undefined) return <ShapeDetailPane row={commandRow} onClose={onClose} />
  if (group === 'actor' && actorRow !== undefined) return <ActorDetailPane row={actorRow} onClose={onClose} />
  return null
}

export function DenialsTab() {
  const search = useSearch({ from: ROUTE_IDS.settings })
  const navigate = useNavigate()
  const repoId = search.repo ?? null
  const group = search.group ?? 'rule'
  const sort = search.sort ?? 'count'
  const [shown, setShown] = useState(TABLE_PAGE_SIZE)
  const [selected, setSelected] = useState<string | null>(null)
  const ledger = useIpcQuery('denials.list')
  const snapshot = useIpcQuery('board.snapshot')
  const repos = useIpcQuery('repos.list')
  const readyRepos = repos.data?.ok === true ? repos.data.repositories.filter(isReadyRepo) : []
  const names = new Map(readyRepos.map((repo) => [repo.id, repo.config.repo]))
  const options = ledger.data === undefined ? readyRepos.map((repo) => ({ repoId: repo.id, label: repo.config.repo })) : repoOptions(readyRepos, ledger.data)
  const repoName = options.find((option) => option.repoId === repoId)?.label ?? repoId ?? ''
  const now = new Date()

  const inspections = snapshot.data === undefined ? [] : repoInspections(snapshot.data, repoId)
  const ruleData = group === 'rule' && ledger.data !== undefined ? denialRows(ledger.data, { repoId, sort, names }) : []
  const commandData = group === 'command' ? commandRows(inspections, sort) : []
  const actorData = group === 'actor' ? actorRows(inspections, sort) : []
  const keys = (group === 'rule' ? ruleData : group === 'command' ? commandData : actorData).map((row) => row.key)
  const selection = useListSelection(keys, { value: selected, onChange: setSelected })
  const selectedKey = selection.selectedKey
  const total = keys.length
  const compact = selectedKey !== null

  function setView(next: { readonly repo: RepoId | null; readonly group: DenialGroup; readonly sort: DenialSort }): void {
    setShown(TABLE_PAGE_SIZE)
    setSelected(null)
    void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'denials', ...next }, replace: true })
  }

  const ledgerNotice = ledger.data === undefined ? null : notice(ledger.data)
  const failures = group === 'rule' ? [] : readFailures(inspections)
  const guardNotes = group === 'rule' ? [] : presentInspections(inspections).flatMap(({ repoName: name, inspection }) => [inspection.capped ? cappedLineCopy(name, inspection.analysed, inspection.summary) : null, attributionLineCopy(name, inspection.attribution)])
  const footnotes = group === 'rule' ? (ledgerNotice?.kind === 'reset' ? [RESET_FOOTNOTE] : []) : guardNotes.filter((note) => note !== null)
  const loading = group === 'rule' ? ledger.isFetching : snapshot.isFetching
  const emptyMessage = group === 'rule' || presentInspections(inspections).length > 0 ? EMPTY_UNFILTERED : EMPTY_LOG

  function refresh(): void {
    void ledger.refetch()
    if (group !== 'rule') void snapshot.refetch()
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-1.5">
          <span title={DENIALS_EXPLAINER} className="min-w-40 flex-1 truncate text-small text-muted-foreground">{DENIALS_EXPLAINER}</span>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <Select value={group} onValueChange={(value) => setView({ repo: repoId, group: value as DenialGroup, sort })}>
              <SelectTrigger className="w-36" aria-label={GROUP_FILTER_LABEL}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GROUPS.map((id) => (
                  <SelectItem key={id} value={id}>
                    {GROUP_LABEL[id]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={repoId ?? 'all'} onValueChange={(value) => setView({ repo: value === 'all' ? null : (value as RepoId), group, sort })}>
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
            <Select value={sort} onValueChange={(value) => setView({ repo: repoId, group, sort: value as DenialSort })}>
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
            <Button variant="ghost" size="small" onClick={refresh} disabled={loading}>
              <RefreshCw aria-hidden="true" className={loading ? 'size-3.5 animate-spin' : 'size-3.5'} />
              {REFRESH_LABEL}
            </Button>
          </div>
        </div>
        {ledgerNotice?.kind === 'error' && group === 'rule' ? <ErrorBanner message={unreadableCopy(ledgerNotice.message)} className="m-4 mb-0" /> : null}
        {failures.map((failure) => (
          <ErrorBanner key={failure.repoName} message={readFailedCopy(failure.repoName, failure.message)} className="m-4 mb-0" />
        ))}
        <ReadinessStates
          key={`${group}:${repoId ?? 'all'}`}
          deps={[...(group === 'rule' ? ruleDependencies(ledger) : snapshotDependencies(snapshot)), optionalDependency(repos)]}
          retries={[ledger.refetch, snapshot.refetch, repos.refetch]}
          isEmpty={total === 0}
          empty={
            <div className="p-4">
              {repoId === null ? (
                <EmptyState icon={ShieldAlert} message={emptyMessage} className="py-6" data-slot="denials-empty" />
              ) : (
                <EmptyState icon={ShieldAlert} message={emptyFilteredCopy(repoName)} action={{ label: SHOW_ALL_ACTION, onClick: () => setView({ repo: null, group, sort }) }} className="py-6" data-slot="denials-empty" />
              )}
            </div>
          }
        >
          {group === 'rule' ? (
            <DataTable columns={ruleColumns(now)} rows={ruleData.slice(0, shown)} rowKey={(row) => row.key} selection={selection} selectedKey={selectedKey} compact={compact} rowSlot="denial-row" remaining={total - shown} onLoadMore={() => setShown(shown + TABLE_PAGE_SIZE)} footnotes={footnotes} />
          ) : group === 'command' ? (
            <DataTable columns={commandColumns(now)} rows={commandData.slice(0, shown)} rowKey={(row) => row.key} selection={selection} selectedKey={selectedKey} compact={compact} rowSlot="denial-shape-row" remaining={total - shown} onLoadMore={() => setShown(shown + TABLE_PAGE_SIZE)} footnotes={footnotes} />
          ) : (
            <DataTable columns={actorColumns(now)} rows={actorData.slice(0, shown)} rowKey={(row) => row.key} selection={selection} selectedKey={selectedKey} compact={compact} rowSlot="denial-actor-row" remaining={total - shown} onLoadMore={() => setShown(shown + TABLE_PAGE_SIZE)} footnotes={footnotes} />
          )}
        </ReadinessStates>
      </div>
      {selectedKey === null ? null : <SelectedPane group={group} selectedKey={selectedKey} rule={ruleData} command={commandData} actor={actorData} now={now} onClose={() => selection.clear()} />}
    </div>
  )
}
