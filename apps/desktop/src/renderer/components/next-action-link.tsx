// The one next-action link a Board row or card carries.
import type { MouseEvent } from 'react'
import type { BoardItemRow } from '@/types/board'
import { nextActionFor } from '@/renderer/pipeline/row-model'
import { openReviewDialog } from '@/renderer/actions/gate/controller'
import { openDecision } from '@/renderer/actions/decision/controller'
import { ticketViewOfItem } from '@/utils/pipeline/stages'

export function NextActionLink({ row }: { readonly row: BoardItemRow }) {
  const action = nextActionFor(row)
  if (action === null) return null

  function handleClick(event: MouseEvent): void {
    event.stopPropagation()
    if (action === null) return
    switch (action.kind) {
      case 'review-plan':
        openReviewDialog(row.item.repoId, row.item.number)
        return
      case 'open-pr':
        window.open(action.url, '_blank')
        return
      case 'decision': {
        const availability = row.decisions[action.decision]
        if (!availability.available) return
        openDecision({ repoId: row.item.repoId, number: row.item.number, decision: action.decision, expected: ticketViewOfItem(row.item), context: availability.context })
      }
    }
  }

  return (
    <button
      type="button"
      onMouseDown={(event) => event.stopPropagation()}
      onFocus={(event) => event.stopPropagation()}
      onClick={handleClick}
      className="max-w-full shrink-0 truncate text-small text-primary-text hover:underline"
    >
      {action.label}
    </button>
  )
}
