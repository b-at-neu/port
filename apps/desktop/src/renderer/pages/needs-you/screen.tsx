// The Needs you screen — everything waiting on the operator, newest first, each with its action inline.
import { useState } from 'react'
import { RefreshCw, Inbox } from 'lucide-react'
import { toast } from 'sonner'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Button } from '@/renderer/components/ui/button'
import { ScreenHeader } from '@/renderer/components/screen-header'
import { Page, RETRY_LABEL } from '@/renderer/components/page'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { EmptyState } from '@/renderer/components/empty-state'
import { useIpcQuery } from '@/renderer/data/query'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { belongsToRepo } from '@/renderer/pipeline/needs-you'
import { listNavigatorRef } from '@/renderer/app/list-navigator'
import { useListSelection } from '@/renderer/app/list-selection'
import { UNDO_LABEL } from '@/renderer/lib/copy'
import { DISMISS_ALL_LABEL, NEEDS_YOU_TITLE, NOTHING_NEEDS_YOU, REFRESH_LABEL, dismissedToast, needsYouLeadCopy, nothingInRepoCopy, restoredToast, showDismissedAction, showDismissedLabel, staleCopy } from '@/renderer/pages/needs-you/copy'
import { DismissedSection } from '@/renderer/pages/needs-you/dismissed-section'
import { dismiss, undismiss } from '@/renderer/pages/needs-you/dismissed'
import { dismissKeyOf } from '@/renderer/pages/needs-you/dismiss-key'
import { DetailBody } from '@/renderer/pages/needs-you/detail-body'
import { groupNeedsYou } from '@/renderer/pages/needs-you/groups'
import { NeedsYouItem } from '@/renderer/pages/needs-you/item'
import { actionFor, emptyStateOf, hasDetail, intentOf, rowExtrasOf, staleForMs } from '@/renderer/pages/needs-you/model'
import { useNeedsYouActions } from '@/renderer/pages/needs-you/row-actions'
import { needsYouPageOf } from '@/renderer/pages/needs-you/readiness'
import { useDismissedNeedsYouItems, useNeedsYouItems, useNeedsYouReadiness } from '@/renderer/pages/needs-you/use-items'
import type { NeedsYouItem as NeedsYouItemModel } from '@/types/board'

export function NeedsYouScreen() {
  const search = useSearch({ from: ROUTE_IDS.needsYou })
  const navigate = useNavigate()
  const snapshotQuery = useIpcQuery('board.snapshot')
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [showDismissed, setShowDismissed] = useState(false)
  const now = new Date()

  const scopedRepo = search.repo ?? null
  const { readiness, retry, githubOf } = useNeedsYouReadiness(scopedRepo === null ? [] : [scopedRepo], { withRepos: true })
  const allItems = useNeedsYouItems()
  // A null repo means no repository is ready, so nothing is listed.
  const items = scopedRepo === null ? [] : allItems.filter((item) => belongsToRepo(item, scopedRepo))
  const reposQuery = useIpcQuery('repos.list')
  const scopedName = reposQuery.data?.ok === true ? reposQuery.data.repositories.find((entry) => entry.id === scopedRepo) : undefined
  const scopedLabel = scopedName === undefined ? (scopedRepo ?? '') : 'config' in scopedName ? scopedName.config.repo : scopedName.displayName
  const allDismissed = useDismissedNeedsYouItems()
  const dismissedList = scopedRepo === null ? [] : allDismissed.filter((item) => belongsToRepo(item, scopedRepo))
  const dismissedShown = showDismissed && dismissedList.length > 0
  const groups = groupNeedsYou(items)
  const ordered = groups.flatMap((group) => group.items)
  const actions = useNeedsYouActions(items)
  const selection = useListSelection(ordered.map(dismissKeyOf), {
    value: search.focus ?? null,
    onChange: (focus) => void navigate({ to: ROUTE_IDS.needsYou, search: { focus, repo: scopedRepo }, replace: true }),
  })

  function runRowAction(item: NeedsYouItemModel): void {
    if (intentOf(item)?.kind === 'expand') setExpandedKey(dismissKeyOf(item))
    actions.run(item)
  }

  const navigatorRef = listNavigatorRef({
    next: () => selection.next(),
    prev: () => selection.prev(),
    open: () => {
      const item = ordered.find((candidate) => dismissKeyOf(candidate) === selection.selectedKey)
      if (item !== undefined) runRowAction(item)
    },
  })

  function dismissItems(dismissing: readonly NeedsYouItemModel[]): void {
    const keys = dismissing.map(dismissKeyOf)
    dismiss(keys)
    toast(dismissedToast(dismissing), { action: { label: UNDO_LABEL, onClick: () => undismiss(keys) } })
  }

  function restoreItems(restoring: readonly NeedsYouItemModel[]): void {
    undismiss(restoring.map(dismissKeyOf))
    toast(restoredToast(restoring))
  }

  const staleMs = snapshotQuery.data === undefined ? null : staleForMs(snapshotQuery.dataUpdatedAt, now)
  const dismissedSection = dismissedShown ? <DismissedSection items={dismissedList} now={now} onRestore={restoreItems} /> : null
  const emptyMessage = scopedRepo === null ? NOTHING_NEEDS_YOU : nothingInRepoCopy(scopedLabel)
  const emptyState = emptyStateOf({ dismissedCount: dismissedList.length, dismissedShown })
  const page = needsYouPageOf({ readiness, github: scopedRepo === null ? null : githubOf(scopedRepo), itemCount: items.length })
  const onRetry = (): void => {
    void actions.refresh({ announce: false })
    retry()
  }

  return (
    <Page
      ref={navigatorRef}
      onMouseDown={selection.surfaceProps().onMouseDown}
      header={
        <ScreenHeader className="h-auto min-h-11 flex-wrap justify-between gap-x-3 gap-y-1 py-1">
          <span>{NEEDS_YOU_TITLE}</span>
          <div className="flex flex-wrap items-center gap-2">
            {staleMs === null ? null : <span className="text-meta font-normal text-attention-dot">{staleCopy(staleMs)}</span>}
            {dismissedList.length > 0 ? (
              <Button variant="ghost" size="small" onClick={() => setShowDismissed((open) => !open)}>
                {showDismissedLabel(dismissedList.length, dismissedShown)}
              </Button>
            ) : null}
            <button
              type="button"
              onClick={() => void actions.refresh({ announce: true })}
              disabled={actions.refreshing}
              className="flex h-7 items-center gap-1.5 rounded-md px-2 text-small text-foreground-secondary hover:bg-accent disabled:opacity-50"
            >
              <RefreshCw aria-hidden="true" className={actions.refreshing ? 'size-3.5 animate-spin' : 'size-3.5'} />
              {REFRESH_LABEL}
            </button>
          </div>
        </ScreenHeader>
      }
      variant="list"
      lead={page.banner === null ? undefined : <ErrorBanner message={page.banner} action={{ label: RETRY_LABEL, onClick: onRetry }} />}
      state={page.state}
      errorMessage={page.errorMessage}
      onRetry={onRetry}
      empty={
        <>
          <EmptyState
            icon={Inbox}
            message={emptyMessage}
            action={emptyState === 'show-dismissed' ? { label: showDismissedAction(dismissedList.length), onClick: () => setShowDismissed(true) } : undefined}
            className="px-4 py-6"
            data-slot="needs-you-empty"
          />
          {dismissedSection}
        </>
      }
    >
      {groups.map((group) => (
        <section key={group.key} aria-label={group.name}>
          <div className="flex h-9 items-center justify-between border-b border-border px-4 text-meta text-muted-foreground">
            <span>
              {group.name} · {group.items.length}
            </span>
            <Button variant="ghost" size="small" onClick={() => dismissItems(group.items)}>
              {DISMISS_ALL_LABEL}
            </Button>
          </div>
          {group.items.map((item) => {
            const key = dismissKeyOf(item)
            const action = actionFor(item, now)
            return (
              <div key={key} {...selection.rowProps(key)}>
                <NeedsYouItem
                  leadCopy={needsYouLeadCopy(item, now)}
                  repo={item.repo}
                  at={item.at}
                  now={now}
                  actionLabel={action.label}
                  actionDisabledReason={action.disabledReason}
                  actionPending={actions.pendingKey === key}
                  onAction={() => runRowAction(item)}
                  secondaryActionLabel={action.secondaryLabel}
                  onSecondaryAction={action.secondaryLabel === undefined ? undefined : () => actions.runSecondary(item)}
                  secondaryActionDisabledReason={action.secondaryDisabledReason ?? null}
                  onDismiss={() => dismissItems([item])}
                  expandable={hasDetail(item)}
                  expanded={expandedKey === key}
                  onToggleExpand={() => setExpandedKey((current) => (current === key ? null : key))}
                  note={rowExtrasOf(item).note}
                  counts={rowExtrasOf(item).counts}
                >
                  <div data-keeps-selection>
                    <DetailBody item={item} />
                  </div>
                </NeedsYouItem>
              </div>
            )
          })}
        </section>
      ))}
      {dismissedSection}
      {actions.dialogs}
    </Page>
  )
}
