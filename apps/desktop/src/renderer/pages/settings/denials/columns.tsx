// The Denials view's column sets, one per grouping; the lower-priority columns drop while a pane is open.
import { StatusPill } from '@/renderer/components/status-pill'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import type { DataTableColumn } from '@/renderer/components/data-table'
import { formatAgoSince } from '@/renderer/lib/time'
import { STAGE_AGENT_NAMES } from '@/renderer/pipeline/copy'
import { ticketRef } from '@/renderer/pages/settings/denials/model'
import type { ActorRowView, ShapeRowView } from '@/renderer/pages/settings/denials/model'
import { actorAttributionPill, burstPillCopy, COLUMN_HEADER, NO_VALUE } from '@/renderer/pages/settings/denials/copy'
import type { DenialRowView } from '@/types/denial-ledger'

function Timed({ iso, now }: { readonly iso: string | null; readonly now: Date }) {
  if (iso === null) return <span className="text-muted-foreground">{NO_VALUE}</span>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="text-muted-foreground">{formatAgoSince(iso, now)}</span>
      </TooltipTrigger>
      <TooltipContent>{iso}</TooltipContent>
    </Tooltip>
  )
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

const COUNT_CLASS = () => 'tabular-nums'

export function ruleColumns(now: Date): readonly DataTableColumn<DenialRowView>[] {
  return [
    { id: 'command', header: COLUMN_HEADER.command, width: null, cell: (row) => <Truncated text={row.entry.rule} />, cellClassName: () => 'font-mono text-meta' },
    { id: 'stage', header: COLUMN_HEADER.stage, width: 'w-24', wide: true, cell: (row) => STAGE_AGENT_NAMES[row.stage] },
    { id: 'repository', header: COLUMN_HEADER.repository, width: 'w-28', wide: true, cell: (row) => row.repoName },
    { id: 'count', header: COLUMN_HEADER.count, width: 'w-16', cell: (row) => `×${String(row.entry.count)}`, cellClassName: () => 'tabular-nums text-right' },
    { id: 'lastSeen', header: COLUMN_HEADER.lastSeen, width: 'w-24', cell: (row) => <Timed iso={row.entry.lastSeenAt} now={now} /> },
    { id: 'lastTicket', header: COLUMN_HEADER.lastTicket, width: 'w-24', wide: true, cell: (row) => ticketRef(row.stage, row.entry.number), cellClassName: COUNT_CLASS },
  ]
}

export function commandColumns(now: Date): readonly DataTableColumn<ShapeRowView>[] {
  return [
    {
      id: 'shape',
      header: COLUMN_HEADER.shape,
      width: null,
      cell: (row) => (
        <span className="flex items-center gap-2">
          <span className="min-w-0 truncate">{row.group.shape}</span>
          {row.group.burst === null ? null : <StatusPill status="attention" label={burstPillCopy(row.group.burst.count, row.group.burst.startedAt, row.group.burst.endedAt)} />}
        </span>
      ),
      cellClassName: () => 'font-mono text-meta',
    },
    { id: 'repository', header: COLUMN_HEADER.repository, width: 'w-28', wide: true, cell: (row) => row.repoName },
    { id: 'denied', header: COLUMN_HEADER.denied, width: 'w-20', cell: (row) => row.group.counts.deny, cellClassName: COUNT_CLASS },
    { id: 'missed', header: COLUMN_HEADER.missed, width: 'w-20', wide: true, cell: (row) => row.group.counts.miss, cellClassName: COUNT_CLASS },
    { id: 'actors', header: COLUMN_HEADER.actors, width: 'w-20', wide: true, cell: (row) => row.group.actorCount, cellClassName: COUNT_CLASS },
    { id: 'lastSeen', header: COLUMN_HEADER.lastSeen, width: 'w-24', cell: (row) => <Timed iso={row.group.lastSeen} now={now} /> },
  ]
}

export function actorColumns(now: Date): readonly DataTableColumn<ActorRowView>[] {
  return [
    { id: 'actor', header: COLUMN_HEADER.actor, width: null, cell: (row) => <Truncated text={row.group.key} />, cellClassName: () => 'font-mono text-meta' },
    {
      id: 'attribution',
      header: COLUMN_HEADER.attribution,
      width: 'w-44',
      wide: true,
      cell: (row) => {
        const pill = actorAttributionPill(row.group.actor, row.group.attribution)
        return <StatusPill status={pill.tone} label={pill.label} />
      },
    },
    { id: 'repository', header: COLUMN_HEADER.repository, width: 'w-28', wide: true, cell: (row) => row.repoName },
    { id: 'denied', header: COLUMN_HEADER.denied, width: 'w-20', cell: (row) => row.group.counts.deny, cellClassName: COUNT_CLASS },
    { id: 'commands', header: COLUMN_HEADER.commands, width: 'w-24', wide: true, cell: (row) => row.group.shapeCount, cellClassName: COUNT_CLASS },
    { id: 'lastSeen', header: COLUMN_HEADER.lastSeen, width: 'w-24', cell: (row) => <Timed iso={row.group.lastSeen} now={now} /> },
  ]
}
