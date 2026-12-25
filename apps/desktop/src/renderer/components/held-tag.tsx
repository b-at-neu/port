// The Board card's and row's beside text: a short muted reason, the full line and its unblocking action in the tooltip.
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { heldDetailCopy } from '@/renderer/pipeline/copy'
import { heldBadgeOf } from '@/renderer/pipeline/row-model'
import type { RowHeld } from '@/types/board'

const FOCUS_RING = 'outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'

export function HeldTag({ held }: { readonly held: RowHeld }) {
  const badge = heldBadgeOf(held)
  if (badge?.detail == null) return null
  const lines = held.entries.map((entry) => heldDetailCopy(entry, held.owner))
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          data-slot="held-tag"
          aria-label={lines.join(' ')}
          className={`max-w-[min(12rem,100%)] shrink-0 truncate text-meta text-muted-foreground ${FOCUS_RING}`}
        >
          {badge.detail}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </TooltipContent>
    </Tooltip>
  )
}
