// The Backlog screen — open, unclaimed issues of the one repository, with a detail pane for the clicked row; Work on claims at once, or after a confirmation for a blocked ticket, and reports by toast. No `useEffect`: the list navigator is registered directly in the render body.
import { useState } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { RefreshCw, ListTodo } from 'lucide-react'
import { unknownRepoCopy } from '@/renderer/lib/copy'
import { Button } from '@/renderer/components/ui/button'
import { ScreenHeader } from '@/renderer/components/screen-header'
import { ConfirmDialog } from '@/renderer/components/confirm-dialog'
import { EmptyState } from '@/renderer/components/empty-state'
import { Page } from '@/renderer/components/page'
import { pageStateOf } from '@/renderer/components/readiness'
import { useReadiness } from '@/renderer/components/use-readiness'
import { ipcQueryOptions, useIpcQuery } from '@/renderer/data/query'
import { useWorkOn } from '@/renderer/actions/claim/use-work-on'
import { listNavigatorRef } from '@/renderer/app/list-navigator'
import { isControlPress, pressZone, useListSelection } from '@/renderer/app/list-selection'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { buildBacklogGroup, staleSinceAt } from '@/renderer/pages/backlog/group'
import { formatAgo } from '@/renderer/lib/time'
import type { BacklogGroupView, BacklogLabelFilter, BacklogRowView, RenderBacklogRow, WorkOnReasons } from '@/types/backlog'
import type { PlanGateChoice } from '@/types/claim'
import {
  BACKLOG_FILTER_CLEAR,
  BACKLOG_NO_REPOS,
  BACKLOG_OPEN_REPOSITORIES,
  BACKLOG_REFRESH,
  BACKLOG_TITLE,
  backlogCountCopy,
  backlogEmptyGroupCopy,
  backlogFilteredEmptyCopy,
  backlogNotReadyCopy,
  backlogUpdatedCopy,
} from '@/renderer/pages/backlog/copy'
import { workOnReasons } from '@/renderer/pages/backlog/confirm'
import { isEpic } from '@/renderer/pages/backlog/epics'
import { workOnConfirmSpec } from '@/renderer/pages/backlog/work-on-confirm'
import { EMPTY_FILTER } from '@/renderer/pages/backlog/filter'
import { backlogDependencies, backlogView } from '@/renderer/pages/backlog/model'
import type { BacklogBody } from '@/renderer/pages/backlog/model'
import { readBacklogCollapsedEpics, readBacklogFilters, setBacklogCollapsedEpic, setBacklogFilter } from '@/renderer/pages/backlog/prefs'
import { navigableRows } from '@/renderer/pages/backlog/sections'
import { rowKey } from '@/renderer/pipeline/row-key'
import { BacklogRow } from '@/renderer/pages/backlog/backlog-row'
import { backlogRowPress, findEpicGroup } from '@/renderer/pages/backlog/detail'
import { BacklogDetailPane } from '@/renderer/pages/backlog/detail-panel'
import { EpicGroup } from '@/renderer/pages/backlog/epic-group'
import { LabelFilterMenu } from '@/renderer/pages/backlog/label-filter-menu'
import { NewTicket } from '@/renderer/pages/backlog/new-ticket'
import type { RepoId } from '@/utils/repos'

type RowProps = ReturnType<ReturnType<typeof useListSelection>['rowProps']>

interface PendingConfirm {
  readonly row: BacklogRowView
  readonly planGate: PlanGateChoice
  readonly reasons: WorkOnReasons
  readonly open: boolean
}

function BacklogHeader({
  count,
  stale,
  now,
  labelFilter,
  newTicket,
  isFetching,
  onRefresh,
}: {
  readonly count: string | null
  readonly stale: number | null
  readonly now: Date
  readonly labelFilter: ReactNode
  readonly newTicket: ReactNode
  readonly isFetching: boolean
  readonly onRefresh: () => void
}) {
  return (
    <ScreenHeader className="h-auto min-h-11 flex-wrap justify-between gap-x-3 gap-y-1 py-1">
      <span>
        {BACKLOG_TITLE}
        {count !== null ? <span className="text-meta font-normal text-muted-foreground"> · {count}</span> : null}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {stale !== null ? <span className="text-meta font-normal text-attention-dot">{backlogUpdatedCopy(formatAgo(now.getTime() - stale))}</span> : null}
        {labelFilter}
        {newTicket}
        <Button variant="ghost" size="small" onClick={onRefresh} disabled={isFetching}>
          <RefreshCw aria-hidden="true" className={isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} />
          {BACKLOG_REFRESH}
        </Button>
      </div>
    </ScreenHeader>
  )
}

function emptyMessageOf(body: Exclude<BacklogBody, { readonly kind: 'repo' }>): string {
  switch (body.kind) {
    case 'no-repos':
      return BACKLOG_NO_REPOS
    case 'unknown-repo':
      return unknownRepoCopy(body.repoId)
    case 'not-ready':
      return backlogNotReadyCopy(body.entry.displayName)
  }
}

function BacklogEmpty({ body, onOpenRepositories }: { readonly body: BacklogBody; readonly onOpenRepositories: () => void }) {
  if (body.kind === 'repo') return null
  return <EmptyState icon={ListTodo} message={emptyMessageOf(body)} action={{ label: BACKLOG_OPEN_REPOSITORIES, onClick: onOpenRepositories }} className="px-4 py-6" />
}

function GroupBody({
  group,
  now,
  rowPropsFor,
  menuOpenKey,
  pendingKeys,
  collapsedEpics,
  setMenuOpenKey,
  onToggleEpic,
  onOpenDetail,
  onPick,
  onClearFilter,
}: {
  readonly group: Extract<BacklogGroupView, { readonly kind: 'loaded' }>
  readonly now: Date
  readonly rowPropsFor: (key: string) => RowProps
  readonly menuOpenKey: string | null
  readonly pendingKeys: ReadonlySet<string>
  readonly collapsedEpics: ReadonlySet<string>
  readonly setMenuOpenKey: (key: string | null) => void
  readonly onToggleEpic: (key: string) => void
  readonly onOpenDetail: (key: string) => void
  readonly onPick: (row: BacklogRowView, planGate: PlanGateChoice) => boolean
  readonly onClearFilter: () => void
}) {
  if (group.items.length === 0) {
    if (group.totalCount > 0) {
      return <EmptyState icon={ListTodo} message={backlogFilteredEmptyCopy(group.repo)} action={{ label: BACKLOG_FILTER_CLEAR, onClick: onClearFilter }} className="px-4" />
    }
    return <EmptyState icon={ListTodo} message={backlogEmptyGroupCopy(group.repo)} className="px-4" />
  }
  const renderRow: RenderBacklogRow = (row, extras) => {
    const key = rowKey(row.repoId, row.number)
    return (
      <BacklogRow
        key={key}
        row={row}
        now={now}
        rowProps={rowPropsFor(key)}
        menuOpen={menuOpenKey === key}
        pending={pendingKeys.has(key)}
        onMenuOpenChange={(next) => setMenuOpenKey(next ? key : null)}
        onPick={(planGate) => onPick(row, planGate)}
        onOpenDetail={() => onOpenDetail(key)}
        {...extras}
      />
    )
  }
  return (
    <div>
      {group.truncatedNote !== null ? <p className="px-4 py-1 text-meta text-muted-foreground">{group.truncatedNote}</p> : null}
      {group.layout.entries.map((entry) => {
        if (entry.kind === 'row') return renderRow(entry.row)
        const key = rowKey(entry.group.epic.repoId, entry.group.epic.number)
        return <EpicGroup key={key} group={entry.group} collapsedEpics={collapsedEpics} onToggleEpic={onToggleEpic} renderRow={renderRow} />
      })}
    </div>
  )
}

export function BacklogScreen() {
  const reposQuery = useIpcQuery('repos.list')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [menuOpenKey, setMenuOpenKey] = useState<string | null>(null)
  const workOn = useWorkOn()
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null)
  const [filters, setFilters] = useState<ReadonlyMap<RepoId, BacklogLabelFilter>>(() => readBacklogFilters())
  const [collapsedEpics, setCollapsedEpics] = useState<ReadonlySet<string>>(() => readBacklogCollapsedEpics())
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const now = new Date()

  const scopedRepo = useSearch({ from: ROUTE_IDS.backlog }).repo ?? null

  const body = backlogView({ reposData: reposQuery.data, scopedRepo })
  const shownRepos = body.kind === 'repo' ? [body.repo] : []
  const queries = useQueries({
    queries: shownRepos.map((r) => ipcQueryOptions('backlog.list', { repoId: r.id })),
  })

  function toggleEpic(key: string): void {
    const next = !collapsedEpics.has(key)
    setCollapsedEpics((previous) => {
      const updated = new Set(previous)
      if (next) updated.add(key)
      else updated.delete(key)
      return updated
    })
    setBacklogCollapsedEpic(key, next)
  }

  const filterOf = (repoId: RepoId): BacklogLabelFilter => filters.get(repoId) ?? EMPTY_FILTER
  function changeFilter(repoId: RepoId, filter: BacklogLabelFilter): void {
    setFilters((previous) => new Map(previous).set(repoId, filter))
    setBacklogFilter(repoId, filter)
  }

  const groups: BacklogGroupView[] = shownRepos.map((r, i) => {
    const q = queries[i]
    return buildBacklogGroup(
      r.id,
      r.repo,
      {
        status: q?.status ?? 'pending',
        data: q?.data,
        isError: q?.isError ?? false,
        dataUpdatedAt: q?.dataUpdatedAt ?? 0,
      },
      filterOf(r.id),
    )
  })

  const group = groups[0]
  const { readiness, retry } = useReadiness(backlogDependencies(reposQuery, group), [() => reposQuery.refetch(), refreshAll])
  const flatRows = navigableRows(groups, collapsedEpics)
  const flatKeys = flatRows.map((row) => rowKey(row.repoId, row.number))
  const selection = useListSelection(flatKeys)
  const detailRow = detailKey === null ? null : (flatRows.find((row) => rowKey(row.repoId, row.number) === detailKey) ?? null)
  const detailEpic = detailRow === null ? null : findEpicGroup(groups, detailRow.repoId, detailRow.number)

  function pick(row: BacklogRowView, planGate: PlanGateChoice): boolean {
    const reasons = workOnReasons(row)
    if (reasons === null) {
      workOn.start(row, planGate)
      return false
    }
    setConfirm({ row, planGate, reasons, open: true })
    return true
  }

  function closeConfirm(): void {
    setConfirm((current) => (current === null ? null : { ...current, open: false }))
  }

  function openDetail(key: string): void {
    selection.select(key)
    setDetailKey(key)
  }

  function closeDetailAndClear(): void {
    selection.clear()
    setDetailKey(null)
  }

  function rowPropsFor(key: string): RowProps {
    const props = selection.rowProps(key)
    return {
      ...props,
      onMouseDown: (event: MouseEvent) => {
        const press = backlogRowPress({
          key,
          detailKey,
          button: event.button,
          onControl: isControlPress(event),
        })
        if (press === 'close') {
          // Without this the focus that follows the press would select the row again.
          event.preventDefault()
          closeDetailAndClear()
          return
        }
        if (press === 'open') openDetail(key)
        else selection.select(key)
      },
    }
  }

  function onSurfaceMouseDown(event: MouseEvent<HTMLElement>): void {
    if (event.button === 0 && pressZone(event, event.currentTarget) === 'blank') closeDetailAndClear()
  }

  const navigatorRef = listNavigatorRef({
    next: () => selection.next(),
    prev: () => selection.prev(),
    close: () => setDetailKey(null),
    open: () => {
      const selected = flatRows.find((row) => rowKey(row.repoId, row.number) === selection.selectedKey)
      if (selected !== undefined && !isEpic(selected)) setMenuOpenKey(rowKey(selected.repoId, selected.number))
    },
  })

  function refreshAll(): void {
    for (const q of queries) void q.refetch()
    void queryClient.invalidateQueries({ queryKey: ['backlog.detail'] })
  }

  const stale = staleSinceAt(
    queries.map((q) => ({
      query: { status: q.status, data: q.data, isError: q.isError, dataUpdatedAt: q.dataUpdatedAt },
    })),
  )
  const isFetching = queries.some((q) => q.isFetching)

  const count = group !== undefined && group.kind === 'loaded' ? backlogCountCopy(group.items.length, group.totalCount) : null
  const labelFilter =
    group !== undefined && group.kind === 'loaded' && group.labelOptions.length > 0 ? (
      <LabelFilterMenu options={group.labelOptions} filter={filterOf(group.repoId)} onChange={(filter) => changeFilter(group.repoId, filter)} />
    ) : null

  return (
    <>
      <Page
        ref={navigatorRef}
        onMouseDown={onSurfaceMouseDown}
        header={<BacklogHeader count={count} stale={stale} now={now} labelFilter={labelFilter} newTicket={body.kind === 'repo' ? <NewTicket repoId={body.repo.id} /> : null} isFetching={isFetching} onRefresh={refreshAll} />}
        variant="list"
        state={pageStateOf(readiness, body.kind !== 'repo')}
        errorMessage={readiness.kind === 'error' || readiness.kind === 'timeout' ? readiness.reason : ''}
        onRetry={retry}
        empty={<BacklogEmpty body={body} onOpenRepositories={() => void navigate({ to: ROUTE_IDS.settings, search: { section: 'repositories' } })} />}
        aside={detailRow !== null ? <BacklogDetailPane row={detailRow} epic={detailEpic} now={now} onClose={() => setDetailKey(null)} /> : undefined}
      >
        {group?.kind !== 'loaded' ? null : (
          <div data-slot="backlog-group" data-repo={group.repo}>
            <GroupBody
              group={group}
              now={now}
              rowPropsFor={rowPropsFor}
              menuOpenKey={menuOpenKey}
              pendingKeys={workOn.pendingKeys}
              collapsedEpics={collapsedEpics}
              setMenuOpenKey={setMenuOpenKey}
              onToggleEpic={toggleEpic}
              onOpenDetail={openDetail}
              onPick={pick}
              onClearFilter={() => changeFilter(group.repoId, EMPTY_FILTER)}
            />
          </div>
        )}
      </Page>
      {confirm === null ? null : (
        <ConfirmDialog
          {...workOnConfirmSpec(confirm.row.number, confirm.reasons)}
          open={confirm.open}
          onCancel={closeConfirm}
          onConfirm={() => {
            closeConfirm()
            workOn.start(confirm.row, confirm.planGate)
          }}
        />
      )}
    </>
  )
}
