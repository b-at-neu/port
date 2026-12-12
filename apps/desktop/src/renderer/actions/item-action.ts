// The board's per-item operator action state, and the one hook every row action goes through.
import type { RepoId } from '@/utils/repos'
import type { BoardItemRow, BoardSnapshot, ItemActionState } from '@/types/board'
import type { OperatorAction } from '@/types/actions'
import type { ActionToast } from '@/types/toast'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { actionResultCopy, moveResultOf } from '@/renderer/pipeline/copy'
import { holdConfirm } from '@/renderer/pipeline/move-copy'
import { holdNeedsConfirm } from '@/renderer/pipeline/row-model'
import { createStore, useStore } from '@/renderer/lib/store'
import { ticketViewOfItem } from '@/utils/pipeline/stages'
import { stageNameOf } from '@/utils/pipeline/stages'

type ItemActionStates = ReadonlyMap<string, ItemActionState>

const itemActions = createStore<ItemActionStates>(new Map())

function itemActionKey(repoId: RepoId, number: number): string {
  return `${repoId}#${String(number)}`
}

/** The same map when every item is still on the board, else a copy without the items absent from every ready repository. */
export function withoutGone(states: ItemActionStates, snapshot: BoardSnapshot): ItemActionStates {
  const live = new Set<string>()
  for (const repo of snapshot.state.repositories) {
    if (!repo.ok) continue
    for (const item of repo.items) live.add(itemActionKey(repo.repoId, item.number))
  }
  const kept = [...states].filter(([key]) => live.has(key))
  return kept.length === states.size ? states : new Map(kept)
}

/** Call once per fresh snapshot: a snapshot is the only signal that tells "no longer on the board" from "not in this frame". */
export function pruneItemActionStates(snapshot: BoardSnapshot): void {
  const current = itemActions.get()
  const next = withoutGone(current, snapshot)
  if (next !== current) itemActions.set(next)
}

export function useItemActionState(repoId: RepoId, number: number): ItemActionState | undefined {
  return useStore(itemActions).get(itemActionKey(repoId, number))
}

export function useItemAction(row: BoardItemRow) {
  const { repoId, kind, number } = row.item
  const key = itemActionKey(repoId, number)
  const state = useItemActionState(repoId, number)

  const mutation = useActionMutation('item.action', {
    confirm: ({ action }) => (action === 'hold' && holdNeedsConfirm(row) ? holdConfirm(row) : null),
    onStart: ({ action }) => setItemActionState(key, { kind: 'pending', action }),
    onSettled: (result, { action }) => setItemActionState(key, result === 'unreachable' ? undefined : { kind: 'result', action, result }),
    toast: {
      result: (output, input): ActionToast | null => {
        const moved = moveResultOf(output)
        if (moved === 'moved') return null
        return {
          tone: moved === 'label-stale' ? 'info' : 'error',
          title: actionResultCopy({
            action: input.action,
            number: row.ticket.ref.number,
            currentStageName: row.item.ticket === null ? null : stageNameOf(ticketViewOfItem(row.item)),
            result: output,
            now: new Date(),
          }),
          description: null,
          action: null,
          cancel: null,
        }
      },
    },
  })

  function request(action: OperatorAction): void {
    if (itemActions.get().get(key)?.kind === 'pending') return
    mutation.request({ repoId, kind, number, action, expected: ticketViewOfItem(row.item) })
  }

  return { state, request, confirmDialog: mutation.confirmDialog }
}

function setItemActionState(key: string, state: ItemActionState | undefined): void {
  const next = new Map(itemActions.get())
  if (state === undefined) next.delete(key)
  else next.set(key, state)
  itemActions.set(next)
}
