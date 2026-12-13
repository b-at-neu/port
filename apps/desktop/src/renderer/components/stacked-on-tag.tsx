// The Board row's "stacked on" tag: a link to the base ticket, or plain text when port has no item for it.
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { stackedOnLabel, stackedOnTooltip } from '@/renderer/pipeline/stack-copy'
import type { RowStack } from '@/types/board'
import { cn } from '@/renderer/lib/utils'

const TAG_CLASS = 'max-w-full shrink-0 truncate rounded-full bg-muted px-1.5 py-0.5 text-meta text-foreground-secondary outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'

export function StackedOnTag({ stack }: { readonly stack: RowStack }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {stack.url !== null ? (
          <a
            href={stack.url}
            target="_blank"
            rel="noreferrer"
            data-slot="stacked-on-tag"
            onMouseDown={(event) => event.stopPropagation()}
            onFocus={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            className={cn(TAG_CLASS, 'hover:underline')}
          >
            {stackedOnLabel(stack)}
          </a>
        ) : (
          <span tabIndex={0} data-slot="stacked-on-tag" className={TAG_CLASS}>
            {stackedOnLabel(stack)}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent>{stackedOnTooltip(stack)}</TooltipContent>
    </Tooltip>
  )
}
