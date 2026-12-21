import { createElement } from 'react'
import type { DiscardLeftoverResult } from '@/types/reclaimer'
import type { ActionToast } from '@/types/toast'
import type { RepoId } from '@/utils/repos'
import type { ConfirmSpec } from '@/renderer/components/confirm-dialog'
import { LeftoverChanges } from '@/renderer/actions/leftover/changes'
import {
  DISCARD_LEFTOVER_FOREIGN,
  DISCARD_LEFTOVER_LABEL,
  discardLeftoverDone,
  discardLeftoverFailed,
  discardLeftoverLive,
  discardLeftoverTitle,
  discardLeftoverUnknownRepo,
} from '@/renderer/actions/leftover/copy'

/** The confirm for discarding a worktree: its body lists the changed files. */
export function discardLeftoverConfirm(label: string, repoId: RepoId, path: string): ConfirmSpec {
  return { title: discardLeftoverTitle(label), description: createElement(LeftoverChanges, { repoId, path }), confirmLabel: DISCARD_LEFTOVER_LABEL, tone: 'destructive' }
}

function toast(tone: ActionToast['tone'], title: string): ActionToast {
  return { tone, title, description: null, action: null, cancel: null }
}

export function discardLeftoverToast(label: string, result: DiscardLeftoverResult): ActionToast {
  if (result.ok) return toast('success', discardLeftoverDone(label))
  switch (result.kind) {
    case 'live':
      return toast('error', discardLeftoverLive(label))
    case 'foreign':
      return toast('error', DISCARD_LEFTOVER_FOREIGN)
    case 'unknown-repo':
      return toast('error', discardLeftoverUnknownRepo(label))
    case 'remove-failed':
      return toast('error', discardLeftoverFailed(label, result.message))
  }
}
