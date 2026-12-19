// The board pane's Override stage write: always confirms, names the session it ends, and reports every refusal as a toast.
import type { OverrideStage } from '@/types/actions'
import type { BoardItemRow } from '@/types/board'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { pendingFor } from '@/renderer/actions/pending-for'
import { overrideConfirm, overridePending, overrideResultToast } from '@/renderer/pipeline/move-copy'
import { ticketViewOfItem } from '@/utils/pipeline/stages'

export function useItemOverride(row: BoardItemRow) {
  const { repoId, kind, number } = row.item
  const approvedHead = row.override.available && row.override.approvedHead
  const mutation = useActionMutation('item.override', {
    confirm: ({ to }) => overrideConfirm(row.ticket.ref.number, to, row.liveStage, approvedHead),
    toast: {
      pending: overridePending(row.ticket.ref.number),
      id: () => `override:${repoId}:${String(number)}`,
      result: (output, { to }) => overrideResultToast(row.ticket.ref.number, to, output, new Date(), approvedHead),
    },
    invalidates: ['board.snapshot'],
  })

  function request(to: OverrideStage): void {
    mutation.request({ repoId, kind, number, to, expected: ticketViewOfItem(row.item) })
  }

  return { request, pending: pendingFor(mutation.pendingInput, row.item), confirmDialog: mutation.confirmDialog }
}
