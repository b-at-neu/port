// DESIGN §4 ActivityTab — Now, Todos, Running and Recent, all read from the snapshot and the transcript.
import type { ReactNode } from 'react'
import { Circle, CircleCheck, Contrast } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { useNow, useSecondsNow } from '@/renderer/lib/clock'
import { formatAgoSince, formatElapsed } from '@/renderer/lib/time'
import { cn } from '@/renderer/lib/utils'
import type { HostedSessionSnapshot, LiveBlock } from '@/types/hosting'
import type { TranscriptEntry } from '@/utils/sessions/transcript'
import { ACTIVITY_NOW_LABEL, ACTIVITY_RECENT_LABEL, ACTIVITY_TODOS_LABEL, editCountsLabel, recentSummary, runningLabel, TODO_STATUS_LABEL, TODOS_EVICTED, TODOS_NONE, todosDropped } from '@/renderer/session/pane/activity-copy'
import { nowOf, recentOf, runningOf } from '@/renderer/session/pane/activity-model'
import type { NowView, RecentRow, TodoItem, TodosView } from '@/renderer/session/pane/activity-model'
import { RunningList } from '@/renderer/session/pane/running-list'

interface ActivityTabProps {
  readonly snapshot: HostedSessionSnapshot
  readonly entries: readonly TranscriptEntry[]
  readonly live: LiveBlock | null
  readonly todos: TodosView
  readonly checks: readonly string[]
}

const DOT_CLASS: Readonly<Record<NowView['tone'], string>> = {
  working: 'bg-working-dot',
  'needs-you': 'bg-phase-needs-you-dot animate-pulse',
  idle: 'bg-idle-dot',
}

function Section({ label, slot, children }: { readonly label: string; readonly slot?: string; readonly children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1.5 wrap-break-word" data-slot={slot}>
      <h3 className="text-small font-medium text-muted-foreground">{label}</h3>
      {children}
    </section>
  )
}

function NowLine({ view }: { readonly view: NowView }) {
  const now = useSecondsNow()
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex flex-wrap items-center gap-x-2 text-body">
        <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', DOT_CLASS[view.tone])} />
        <span aria-live="polite" className="min-w-0">{view.label}</span>
        {view.since !== null ? <span className="text-muted-foreground tabular-nums">· {formatElapsed(now.getTime() - new Date(view.since).getTime())}</span> : null}
      </div>
      {view.detail !== null ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="truncate pl-4 font-mono text-small text-muted-foreground">{view.detail}</span>
          </TooltipTrigger>
          <TooltipContent className="wrap-anywhere">{view.detail}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  )
}

function TodoRow({ item }: { readonly item: TodoItem }) {
  const iconClass = 'mt-0.5 size-3.5 shrink-0'
  return (
    <li className="flex items-start gap-2 text-small">
      {item.status === 'completed' ? <CircleCheck aria-hidden="true" className={cn(iconClass, 'text-success-dot')} /> : null}
      {item.status === 'in_progress' ? <Contrast aria-hidden="true" className={cn(iconClass, 'text-working-dot')} /> : null}
      {item.status === 'pending' ? <Circle aria-hidden="true" className={cn(iconClass, 'text-muted-foreground')} /> : null}
      <span className="sr-only">{TODO_STATUS_LABEL[item.status]}: </span>
      <span className={cn('min-w-0', item.status === 'completed' && 'text-foreground-secondary', item.status === 'in_progress' && 'font-medium')}>{item.content}</span>
    </li>
  )
}

function TodosSection({ todos }: { readonly todos: TodosView }) {
  return (
    <Section label={ACTIVITY_TODOS_LABEL} slot="activity-todos">
      {todos.kind === 'list' ? (
        <>
          <ul className="flex flex-col gap-1.5">
            {todos.items.map((item, index) => (
              <TodoRow key={`${String(index)}-${item.content}`} item={item} />
            ))}
          </ul>
          {todos.droppedCount > 0 ? <p className="text-small text-muted-foreground">{todosDropped(todos.droppedCount)}</p> : null}
        </>
      ) : (
        <p className="text-small text-muted-foreground">{todos.kind === 'evicted' ? TODOS_EVICTED : TODOS_NONE}</p>
      )}
    </Section>
  )
}

function RecentItem({ row, now }: { readonly row: RecentRow; readonly now: Date }) {
  return (
    <li className="flex h-7 items-center gap-2 text-small">
      <span className="min-w-0 flex-1 truncate text-foreground-secondary" title={recentSummary(row)}>
        {recentSummary(row)}
        {row.kind === 'edit' ? (
          <span aria-label={editCountsLabel(row.additions, row.deletions)} className="tabular-nums">
            {' · '}
            <span aria-hidden="true" className="text-diff-added-foreground">
              +{row.additions}
            </span>{' '}
            <span aria-hidden="true" className="text-diff-removed-foreground">
              −{row.deletions}
            </span>
          </span>
        ) : null}
      </span>
      <span className="shrink-0 text-muted-foreground tabular-nums">{formatAgoSince(row.at, now)}</span>
    </li>
  )
}

export function ActivityTab({ snapshot, entries, live, todos, checks }: ActivityTabProps) {
  const now = useNow()
  const running = runningOf(snapshot, entries)
  const recent = recentOf(entries)
  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
      <Section label={ACTIVITY_NOW_LABEL}>
        <NowLine view={nowOf(snapshot, entries, live, checks)} />
      </Section>
      <TodosSection todos={todos} />
      {running.length > 0 ? (
        <Section label={runningLabel(running.length)} slot="activity-running">
          <RunningList sessionKey={snapshot.sessionKey} rows={running} />
        </Section>
      ) : null}
      {recent.length > 0 ? (
        <Section label={ACTIVITY_RECENT_LABEL}>
          <ul className="flex flex-col">
            {recent.map((row) => (
              <RecentItem key={row.key} row={row} now={now} />
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  )
}
