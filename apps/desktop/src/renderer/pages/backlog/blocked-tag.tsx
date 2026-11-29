// The Backlog row's `Blocked` pill — a tooltip that names each open blocker, or says the blocker read was partial.
import { StatusPill } from '@/renderer/components/status-pill'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import {
  BACKLOG_BLOCKED_LABEL,
  BACKLOG_BLOCKED_TOOLTIP_HEADING,
  BACKLOG_BLOCKERS_UNKNOWN_LABEL,
  backlogBlockerLine,
  backlogBlockersUnknownCopy,
  backlogBlockerTruncatedCopy,
} from '@/renderer/pages/backlog/copy'
import type { BacklogRowView } from '@/types/backlog'
import { blockedStateOf } from '@/renderer/pages/backlog/confirm'

const FOCUS_RING = 'outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'

export function BlockedTag({ row }: { readonly row: BacklogRowView }) {
  const state = blockedStateOf(row)
  if (state === null) return null
  if (state.kind === 'unknown') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} data-slot="backlog-blockers-unknown" className={`shrink-0 rounded-full ${FOCUS_RING}`}>
            <StatusPill status="attention" label={BACKLOG_BLOCKERS_UNKNOWN_LABEL} />
          </span>
        </TooltipTrigger>
        <TooltipContent>
          <p>{backlogBlockersUnknownCopy(state.shown, state.total)}</p>
        </TooltipContent>
      </Tooltip>
    )
  }
  const { blockers, truncation } = state
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} data-slot="backlog-blocked" className={`shrink-0 rounded-full ${FOCUS_RING}`}>
          <StatusPill status="attention" label={BACKLOG_BLOCKED_LABEL} />
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <p>{BACKLOG_BLOCKED_TOOLTIP_HEADING}</p>
        <ul>
          {blockers.map((blocker) => (
            <li key={blocker.number}>{backlogBlockerLine(blocker)}</li>
          ))}
        </ul>
        {truncation !== null ? <p>{backlogBlockerTruncatedCopy(truncation.shown, truncation.total)}</p> : null}
      </TooltipContent>
    </Tooltip>
  )
}
