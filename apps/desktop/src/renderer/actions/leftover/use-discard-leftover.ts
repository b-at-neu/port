import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { discardLeftoverConfirm, discardLeftoverToast } from '@/renderer/actions/leftover/model'
import { discardLeftoverPending } from '@/renderer/actions/leftover/copy'

/** Force-removes a stage worktree that blocks a launch, after a confirm listing its changed files. `labelOf` names the ticket by the worktree's path. */
export function useDiscardLeftover(labelOf: (path: string) => string) {
  return useActionMutation('worktrees.discardLeftover', {
    confirm: ({ id, path }) => discardLeftoverConfirm(labelOf(path), id, path),
    toast: {
      pending: ({ path }) => discardLeftoverPending(labelOf(path)),
      id: ({ path }) => `discard-leftover:${path}`,
      result: (result, { path }) => discardLeftoverToast(labelOf(path), result),
    },
    invalidates: ['board.snapshot', 'worktrees.report'],
  })
}
