// One session on the Board item pane: a type chip in its phase colour, a Live badge when running, and its timing.
import type { TicketSessionLink } from '@/types/board'
import { sessionLinkAccessibleName, sessionLinkMeta, sessionLinkName } from '@/renderer/pipeline/copy'
import { sessionTone } from '@/renderer/pipeline/phase-model'
import { PhasePill } from '@/renderer/components/phase-pill'
import { StatusPill } from '@/renderer/components/status-pill'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'

interface SessionLinkRowProps {
  readonly link: TicketSessionLink
  readonly now: Date
  readonly onOpen: (link: TicketSessionLink) => void
}

export function SessionLinkRow({ link, now, onOpen }: SessionLinkRowProps) {
  const row = (
    <button
      type="button"
      aria-label={sessionLinkAccessibleName(link, now)}
      onClick={() => onOpen(link)}
      className="flex min-h-6 w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-sm px-1 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <PhasePill tone={sessionTone(link)} label={sessionLinkName(link.who)} />
      {link.state === 'live' ? <StatusPill status="working" label="Live" /> : null}
      <span className="min-w-0 text-meta wrap-anywhere text-muted-foreground tabular-nums">{sessionLinkMeta(link, now)}</span>
    </button>
  )
  if (link.title === null) return row
  return (
    <Tooltip>
      <TooltipTrigger asChild>{row}</TooltipTrigger>
      <TooltipContent>{link.title}</TooltipContent>
    </Tooltip>
  )
}
