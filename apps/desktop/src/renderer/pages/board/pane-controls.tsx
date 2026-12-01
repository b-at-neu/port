// The item pane's actions row: Hold or Resume, Override stage, Refresh and one decision button, each only when it applies.
import type { ReactNode } from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/renderer/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import type { OperatorAction } from '@/types/actions'
import type { BoardItemRow } from '@/types/board'
import { openDecision } from '@/renderer/actions/decision/controller'
import { openReviewDialog } from '@/renderer/actions/gate/controller'
import { useItemAction } from '@/renderer/actions/item-action'
import { useItemOverride } from '@/renderer/actions/item-override'
import { OVERRIDE_MENU_LABEL } from '@/renderer/pages/board/copy'
import { paneControlsOf } from '@/renderer/pages/board/model'
import { ACTION_BUTTON_LABELS, ACTION_PENDING_LABELS, DECISION_BUTTON_LABELS, REVIEW_PLAN_LABEL, actionInProgressTooltip } from '@/renderer/pipeline/copy'
import { OVERRIDE_TARGET_LABELS } from '@/renderer/pipeline/move-copy'
import { actionNoteFor, decisionNoteFor } from '@/renderer/pipeline/row-model'
import { mergeFirstNote } from '@/renderer/pipeline/stack-copy'

interface PaneControlsProps {
  readonly row: BoardItemRow
}

export function PaneControls({ row }: PaneControlsProps) {
  const { item, ticket } = row
  const { state, request, confirmDialog } = useItemAction(row)
  const override = useItemOverride(row)
  const controls = paneControlsOf(row)
  const pendingAction = state?.kind === 'pending' ? state.action : null
  const busy = pendingAction !== null || override.pending

  const note = actionNoteFor(row, state)
  const decisionNote = decisionNoteFor(row)

  function actionButton(action: OperatorAction): ReactNode {
    return (
      <Guarded busy={busy} own={pendingAction === action} number={ticket.ref.number}>
        <Button variant="outline" size="small" disabled={busy} onClick={() => request(action)}>
          {pendingAction === action ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : null}
          {pendingAction === action ? ACTION_PENDING_LABELS[action] : ACTION_BUTTON_LABELS[action]}
        </Button>
      </Guarded>
    )
  }

  const { decision } = controls
  const hasControls = controls.toggle !== null || controls.overrideTargets.length > 0 || controls.refresh || decision !== null

  return (
    <div className="flex flex-col gap-2">
      {hasControls ? (
        <div className="flex flex-wrap gap-2">
          {controls.toggle !== null ? actionButton(controls.toggle) : null}
          {controls.overrideTargets.length > 0 ? (
            <Guarded busy={busy} own={override.pending} number={ticket.ref.number}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="small" disabled={busy}>
                    {override.pending ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : null}
                    {OVERRIDE_MENU_LABEL}
                    <ChevronDown aria-hidden="true" className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {controls.overrideTargets.map((to) => (
                    <DropdownMenuItem key={to} onSelect={() => override.request(to)}>
                      {OVERRIDE_TARGET_LABELS[to]}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </Guarded>
          ) : null}
          {controls.refresh ? actionButton('refresh') : null}
          {decision !== null ? (
            <Button
              variant="outline"
              size="small"
              disabled={busy}
              onClick={() => {
                if (decision.kind === 'review-plan') {
                  openReviewDialog(item.repoId, item.number)
                  return
                }
                const availability = row.decisions[decision.decision]
                if (availability.available) openDecision({ repoId: item.repoId, number: item.number, decision: decision.decision, expected: row.view, context: availability.context })
              }}
            >
              {decision.kind === 'review-plan' ? REVIEW_PLAN_LABEL : DECISION_BUTTON_LABELS[decision.decision]}
            </Button>
          ) : null}
        </div>
      ) : null}
      {note !== null ? <p className="text-small text-muted-foreground">{note}</p> : null}
      {decisionNote !== null ? <p className="text-small text-muted-foreground">{decisionNote}</p> : null}
      {row.stack !== null && row.stack.mergeOrder !== null ? <p className="text-small text-muted-foreground">{mergeFirstNote(row.stack, ticket.ref.key)}</p> : null}
      {confirmDialog}
      {override.confirmDialog}
    </div>
  )
}

/** While another control's write is in flight, explains why this one is disabled. */
function Guarded({ busy, own, number, children }: { readonly busy: boolean; readonly own: boolean; readonly number: number; readonly children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span>{children}</span>
      </TooltipTrigger>
      {busy && !own ? <TooltipContent>{actionInProgressTooltip(number)}</TooltipContent> : null}
    </Tooltip>
  )
}
