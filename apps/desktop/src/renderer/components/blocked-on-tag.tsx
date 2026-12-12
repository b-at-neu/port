// The Board row's "held on" tag: one pill naming the most specific thing a blocked ticket waits on.
import { InlineMarkdown } from '@/renderer/components/markdown'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { blockedOnTag } from '@/renderer/pipeline/blocked-on'
import { BLOCKED_DEPENDENCY_HEADING, blockedDependencyLine, blockedTagLabel, blockedTagSummary, blockedTruncatedCopy } from '@/renderer/pipeline/copy'
import type { BlockedOn } from '@/types/board'
import { cn } from '@/renderer/lib/utils'

const FOCUS_RING = 'outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'

/** `wrap` lets a reason chip use several lines (the card); without it the reason is one truncated line (the fixed-height row). */
export function BlockedOnTag({ blockedOn, wrap = false }: { readonly blockedOn: BlockedOn; readonly wrap?: boolean }) {
  const tag = blockedOnTag(blockedOn)
  const reason = tag.kind === 'session' || tag.kind === 'comment'
  const wrapped = reason && wrap
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          data-slot="blocked-on-tag"
          aria-label={blockedTagSummary(tag)}
          className={cn(
            'bg-muted px-1.5 py-0.5 text-meta text-foreground-secondary',
            FOCUS_RING,
            wrapped ? 'min-w-0 max-w-full rounded-md text-left break-words whitespace-normal line-clamp-3' : 'shrink-0 rounded-full',
            reason && !wrapped && 'max-w-48 truncate',
          )}
        >
          {reason ? <InlineMarkdown source={blockedTagLabel(tag)} /> : blockedTagLabel(tag)}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {tag.kind === 'dependency' ? (
          <>
            <p>{BLOCKED_DEPENDENCY_HEADING}</p>
            <ul>
              {tag.open.map((blocker) => (
                <li key={blocker.number}>{blockedDependencyLine(blocker)}</li>
              ))}
            </ul>
            {tag.total > tag.shown ? <p>{blockedTruncatedCopy(tag.shown, tag.total)}</p> : null}
          </>
        ) : (
          <p>{blockedTagSummary(tag)}</p>
        )}
      </TooltipContent>
    </Tooltip>
  )
}
