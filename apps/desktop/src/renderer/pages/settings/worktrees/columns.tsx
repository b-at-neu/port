// The Worktrees view's columns; the lower-priority ones drop while a pane is open.
import { StatusPill } from '@/renderer/components/status-pill'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import type { DataTableColumn } from '@/renderer/components/data-table'
import { COLUMN_HEADER, LEFTOVER_LABEL, LIVE_LABEL, NO_SESSION_LABEL, NO_VALUE, STATUS_LABEL, UNTRACKED_LABEL } from '@/renderer/pages/settings/worktrees/copy'
import { STATUS_PILL } from '@/renderer/pages/settings/worktrees/rows'
import type { WorktreeRowView } from '@/renderer/pages/settings/worktrees/rows'

export function issueUrl(repo: string, issue: number): string {
  return `https://github.com/${repo}/issues/${String(issue)}`
}

function Truncated({ text }: { readonly text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="block truncate">{text}</span>
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  )
}

function TicketCell({ row }: { readonly row: WorktreeRowView }) {
  if (row.number === null) return <span className="text-muted-foreground">{NO_VALUE}</span>
  return (
    <a href={issueUrl(row.repoName, row.number)} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} className="text-primary-text hover:underline">
      #{row.number}
    </a>
  )
}

function StatusCell({ row }: { readonly row: WorktreeRowView }) {
  if (row.worktree === null) return <span className="text-muted-foreground">{UNTRACKED_LABEL}</span>
  return (
    <span className="flex items-center gap-2">
      <StatusPill status={STATUS_PILL[row.status]} label={STATUS_LABEL[row.status]} />
      {row.leftover ? <StatusPill status="attention" label={LEFTOVER_LABEL} /> : null}
    </span>
  )
}

export function worktreeColumns(): readonly DataTableColumn<WorktreeRowView>[] {
  return [
    { id: 'ticket', header: COLUMN_HEADER.ticket, width: 'w-20', cell: (row) => <TicketCell row={row} />, cellClassName: () => 'tabular-nums' },
    { id: 'title', header: COLUMN_HEADER.title, width: null, wide: true, cell: (row) => (row.title === null ? <span className="text-muted-foreground">{NO_VALUE}</span> : <Truncated text={row.title} />) },
    { id: 'branch', header: COLUMN_HEADER.branch, width: 'w-52', cell: (row) => (row.branch === null ? NO_VALUE : <Truncated text={row.branch} />), cellClassName: () => 'font-mono text-meta' },
    { id: 'repository', header: COLUMN_HEADER.repository, width: 'w-28', wide: true, cell: (row) => row.repoName },
    { id: 'status', header: COLUMN_HEADER.status, width: 'w-44', cell: (row) => <StatusCell row={row} /> },
    { id: 'session', header: COLUMN_HEADER.session, width: 'w-20', cell: (row) => (row.live ? <StatusPill status="working" label={LIVE_LABEL} /> : <span className="text-muted-foreground">{NO_SESSION_LABEL}</span>) },
    { id: 'path', header: COLUMN_HEADER.path, width: 'w-64', wide: true, cell: (row) => <Truncated text={row.path} />, cellClassName: () => 'font-mono text-meta' },
  ]
}
