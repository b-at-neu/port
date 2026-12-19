// The Board screen — header, banners, the list's phase groups or the kanban, and the detail pane.
import type { QueryClient } from '@tanstack/react-query'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { LayoutGrid } from 'lucide-react'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { EmptyState } from '@/renderer/components/empty-state'
import { TicketRow } from '@/renderer/components/ticket-row'
import { ipcQueryOptions, observeIpcQuery, useIpcQuery } from '@/renderer/data/query'
import { ROUTE_IDS } from '@/renderer/app/routes'
import type { BoardItemRef, BoardSearch, BoardView } from '@/types/router'
import { projectBoard } from '@/renderer/pipeline/project'
import type { BoardItemRow } from '@/types/board'
import type { RepoId } from '@/utils/repos'
import { listNavigatorRef } from '@/renderer/app/list-navigator'
import { useListSelection } from '@/renderer/app/list-selection'
import { pruneItemActionStates } from '@/renderer/actions/item-action'
import { BoardBanners } from '@/renderer/pages/board/banners'
import { BoardHeader } from '@/renderer/pages/board/header'
import { ItemPane } from '@/renderer/pages/board/item-pane'
import { Page } from '@/renderer/components/page'
import { pageStateOf, reposListDependency, snapshotDependency } from '@/renderer/components/readiness'
import type { Dependency } from '@/renderer/components/readiness'
import { useReadiness } from '@/renderer/components/use-readiness'
import { NONE_READY_EMPTY, NOTHING_ASSIGNED_EMPTY, NO_REPOSITORIES_EMPTY, OPEN_REPOSITORIES_LABEL, githubReadFailedCopy } from '@/renderer/pages/board/copy'
import { boardEmptyOf, boardGithubRead } from '@/renderer/pages/board/model'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { boardPhaseGroups } from '@/renderer/pipeline/phase-groups'
import type { BoardPhaseGroup } from '@/renderer/pipeline/phase-groups'
import { boardColumns } from '@/renderer/pipeline/columns'
import { BoardKanban, BoardKanbanSkeleton, KANBAN_MIN_WIDTH_PX } from '@/renderer/pages/board/kanban'
import { readBoardView, setBoardView } from '@/renderer/pages/board/prefs'
import { operatorJoinedOf, rowKey } from '@/renderer/pipeline/row-model'
import type { DispatchRecord } from '@/types/dispatch'

// Registered once from main.ts's boot — never a useEffect inside the
// component.
export function connectItemActionPruning(client: QueryClient): () => void {
  return observeIpcQuery(client, 'board.snapshot', undefined, (result) => {
    if (result.status === 'success') pruneItemActionStates(result.data)
  })
}

// A pull request number still selects its ticket, so an older `?item=` link resolves.
function sameItem(row: BoardItemRow, ref: BoardItemRef): boolean {
  return row.item.repoId === ref.repoId && (row.ticket.ref.number === ref.number || row.ticket.pullRequest?.number === ref.number)
}

export function BoardScreen() {
  const search = useSearch({ from: ROUTE_IDS.board })
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const query = useIpcQuery('board.snapshot')
  const reposQuery = useIpcQuery('repos.list')
  const sessions = useIpcQuery('session.list')
  const refresh = useActionMutation('board.refresh', {
    onResult: (fresh) => queryClient.setQueryData(ipcQueryOptions('board.snapshot').queryKey, fresh),
  })
  const now = new Date()

  const snapshot = query.data ?? null

  function setSearch(patch: Partial<BoardSearch>): void {
    void navigate({ to: ROUTE_IDS.board, search: (prev: BoardSearch) => ({ ...prev, ...patch }) })
  }

  function selectRow(row: BoardItemRow | null): void {
    setSearch({ item: row !== null ? { repoId: row.item.repoId, number: row.ticket.ref.number } : null })
  }

  const repo = search.repo ?? null

  const view = search.view ?? readBoardView()
  const kanban = view === 'board'

  const projection = snapshot !== null ? projectBoard({ snapshot, now, sessions: sessions.data ?? [] }) : null
  // A null repo means no repository is ready, so nothing is listed.
  const groups = projection !== null && repo !== null && !kanban ? boardPhaseGroups(projection.rows, { repo }) : []
  const groupRows = groups.flatMap((group) => group.rows)
  const columns = projection !== null && repo !== null && kanban ? boardColumns(projection.rows, { repo }) : []
  const allRows = kanban ? columns.flatMap((column) => column.cards.map((card) => card.row)) : groupRows

  // An item that no longer matches any row closes the pane silently.
  const itemRef = search.item ?? null
  const selectedRow = itemRef !== null ? (allRows.find((row) => sameItem(row, itemRef)) ?? null) : null

  const selection = useListSelection(allRows.map(rowKey), {
    value: selectedRow !== null ? rowKey(selectedRow) : null,
    onChange: (key) => selectRow(key !== null ? (allRows.find((row) => rowKey(row) === key) ?? null) : null),
  })

  const navigatorRef = listNavigatorRef({
    next: () => selection.next(),
    prev: () => selection.prev(),
    // J/K already opens the pane on every move (above); Enter on an
    // already-selected row has nothing further to do.
    open: () => undefined,
    close: () => {
      if (selectedRow !== null) selectRow(null)
    },
  })

  const report = selectedRow !== null && snapshot !== null ? snapshot.tick.find((r) => r.repoId === selectedRow.item.repoId) : undefined
  const owner = selectedRow !== null && snapshot !== null ? (snapshot.dispatch.find((d) => d.repoId === selectedRow.item.repoId)?.owner ?? 'none') : 'none'

  function recordsFor(repoId: RepoId): readonly DispatchRecord[] {
    const status = snapshot?.dispatch.find((d) => d.repoId === repoId)
    return status !== undefined && status.state.kind === 'active' ? status.state.recent : []
  }

  function renderGroup(group: BoardPhaseGroup) {
    return (
      <div key={group.key}>
        <h3 className="flex items-center gap-1.5 bg-sidebar px-4 py-1 text-small font-medium text-foreground-secondary">
          <PhaseDot tone={group.tone} />
          {group.name}
          <span className="tabular-nums text-muted-foreground">· {group.rows.length}</span>
        </h3>
        {group.rows.map((row) => (
          <TicketRow key={rowKey(row)} row={row} rowProps={selection.rowProps(rowKey(row))} operatorJoined={operatorJoinedOf(recordsFor(row.item.repoId), row)} />
        ))}
      </div>
    )
  }

  const emptyKind = snapshot !== null ? boardEmptyOf(snapshot, repo) : null
  const banners = snapshot !== null && projection !== null ? <BoardBanners snapshot={snapshot} projection={projection} repo={repo} /> : null

  const deps: Dependency[] = [reposListDependency(reposQuery), snapshotDependency(query)]
  if (snapshot !== null) {
    deps.push(snapshot.runStates.store.kind === 'unread' ? { kind: 'pending' } : { kind: 'settled' })
    const github = boardGithubRead(snapshot)
    deps.push(github.kind === 'failed' ? { kind: 'failed', reason: githubReadFailedCopy(github.failure, github.message) } : github)
  }
  const { readiness, retry } = useReadiness(deps, [() => refresh.request({}), () => reposQuery.refetch()])

  function openRepositories(): void {
    void navigate({ to: ROUTE_IDS.settings, search: { section: 'repositories' } })
  }

  const empty = (
    <>
      {banners}
      {emptyKind === 'no-repositories' ? (
        <EmptyState icon={LayoutGrid} message={NO_REPOSITORIES_EMPTY} action={{ label: OPEN_REPOSITORIES_LABEL, onClick: openRepositories }} className="px-4 py-6" />
      ) : emptyKind === 'none-ready' ? (
        <EmptyState icon={LayoutGrid} message={NONE_READY_EMPTY} action={{ label: OPEN_REPOSITORIES_LABEL, onClick: openRepositories }} className="px-4 py-6" />
      ) : emptyKind === 'nothing-assigned' ? (
        <EmptyState icon={LayoutGrid} message={NOTHING_ASSIGNED_EMPTY} className="px-4 py-6" />
      ) : null}
    </>
  )

  return (
    <Page
      ref={navigatorRef}
      onMouseDown={selection.surfaceProps().onMouseDown}
      header={
        <BoardHeader
          refreshing={refresh.pending}
          onRefresh={() => refresh.request({})}
          view={view}
          onViewChange={(nextView: BoardView) => {
            setSearch({ view: nextView })
            setBoardView(nextView)
          }}
        />
      }
      variant="list"
      bodyClassName={kanban ? 'flex flex-col overflow-hidden' : undefined}
      state={pageStateOf(readiness, emptyKind === 'no-repositories' || emptyKind === 'none-ready' || allRows.length === 0)}
      loading={kanban ? <BoardKanbanSkeleton /> : undefined}
      errorMessage={readiness.kind === 'error' || readiness.kind === 'timeout' ? readiness.reason : ''}
      onRetry={retry}
      empty={empty}
      aside={selectedRow !== null ? <ItemPane row={selectedRow} report={report} owner={owner} onClose={() => selectRow(null)} pageMinWidth={kanban ? KANBAN_MIN_WIDTH_PX : undefined} /> : undefined}
    >
      <div className={kanban ? 'flex min-h-0 flex-1 flex-col' : undefined}>
        {banners}
        {kanban ? <BoardKanban columns={columns} selection={selection} operatorJoined={(row) => operatorJoinedOf(recordsFor(row.item.repoId), row)} /> : groups.map(renderGroup)}
      </div>
    </Page>
  )
}
