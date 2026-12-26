// The Needs you row: a status dot, lead copy, a repo tag, relative age,
// and one inline action, with a caret to expand more detail in place.
import type { ReactNode } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { cn } from '@/renderer/lib/utils'
import { Button } from '@/renderer/components/ui/button'
import { IconButton } from '@/renderer/components/icon-button'
import { EditCounts } from '@/renderer/components/tool-call-row'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { exactTime, formatAgoSince } from '@/renderer/lib/time'
import { COLLAPSE_DETAILS_LABEL, DISMISS_LABEL, EXPAND_DETAILS_LABEL, WORKING_LABEL } from '@/renderer/pages/needs-you/copy'

interface NeedsYouItemProps {
  readonly leadCopy: string
  readonly repo: string | null
  readonly at: string | null
  readonly now: Date
  readonly actionLabel: string
  readonly actionDisabledReason: string | null
  readonly actionPending: boolean
  readonly onAction: () => void
  readonly secondaryActionLabel?: string
  readonly onSecondaryAction?: () => void
  readonly secondaryActionDisabledReason?: string | null
  /** Adds a trailing icon-only Dismiss button. */
  readonly onDismiss?: () => void
  readonly expandable: boolean
  readonly expanded: boolean
  readonly onToggleExpand: () => void
  /** A muted second line under the lead, e.g. an agent's reason. */
  readonly note?: string | null
  readonly counts?: { readonly additions: number; readonly deletions: number } | null
  readonly children?: ReactNode
}

export function NeedsYouItem({
  leadCopy,
  repo,
  at,
  now,
  actionLabel,
  actionDisabledReason,
  actionPending,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  secondaryActionDisabledReason,
  onDismiss,
  expandable,
  expanded,
  onToggleExpand,
  note,
  counts,
  children,
}: NeedsYouItemProps) {
  return (
    <div data-slot="needs-you-item" className="flex flex-col border-b border-border">
      <div className={cn('flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1 px-4 text-body', note ? 'py-1.5' : 'py-1')}>
        <PhaseDot tone={NEEDS_YOU_TONE} />
        {expandable ? (
          <button type="button" onClick={onToggleExpand} className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent" aria-label={expanded ? COLLAPSE_DETAILS_LABEL : EXPAND_DETAILS_LABEL}>
            <ChevronRight aria-hidden="true" className={cn('size-3.5 transition-transform', expanded && 'rotate-90')} />
          </button>
        ) : null}
        {note ? (
          <div className="flex min-w-40 flex-1 flex-col">
            <span title={leadCopy} className="truncate text-foreground">{leadCopy}</span>
            <span className="truncate text-meta text-muted-foreground" title={note}>
              {note}
            </span>
          </div>
        ) : (
          <span title={leadCopy} className="min-w-40 flex-1 truncate text-foreground">{leadCopy}</span>
        )}
        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
          {counts ? <EditCounts diff={{ ...counts, isNewFile: false }} /> : null}
          {repo !== null ? <span title={repo} className="max-w-40 truncate text-meta text-muted-foreground">{repo}</span> : null}
          {at !== null ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="shrink-0 text-meta tabular-nums text-muted-foreground">{formatAgoSince(at, now)}</span>
              </TooltipTrigger>
              <TooltipContent>{exactTime(at)}</TooltipContent>
            </Tooltip>
          ) : null}
          {actionDisabledReason !== null ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button variant="ghost" size="small" disabled className="shrink-0">
                    {actionLabel}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>{actionDisabledReason}</TooltipContent>
            </Tooltip>
          ) : (
            <Button variant="ghost" size="small" onClick={onAction} disabled={actionPending} className="shrink-0">
              {actionPending ? WORKING_LABEL : actionLabel}
            </Button>
          )}
          {secondaryActionLabel !== undefined && onSecondaryAction !== undefined ? (
            secondaryActionDisabledReason != null ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span>
                    <Button variant="outline" size="small" disabled className="shrink-0">
                      {secondaryActionLabel}
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{secondaryActionDisabledReason}</TooltipContent>
              </Tooltip>
            ) : (
              <Button variant="outline" size="small" onClick={onSecondaryAction} disabled={actionPending} className="shrink-0">
                {secondaryActionLabel}
              </Button>
            )
          ) : null}
          {onDismiss !== undefined ? (
            <IconButton label={DISMISS_LABEL} onClick={onDismiss}>
              <X aria-hidden="true" />
            </IconButton>
          ) : null}
        </div>
      </div>
      {expanded ? children : null}
    </div>
  )
}
