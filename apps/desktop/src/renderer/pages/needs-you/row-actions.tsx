// Every Needs you write, each on `useActionMutation`, plus the dialogs they open.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { NeedsYouItem } from '@/types/board'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { TickContention } from '@/types/tick'
import type { ConfirmSpec } from '@/renderer/components/confirm-dialog'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useDiscardLeftover } from '@/renderer/actions/leftover/use-discard-leftover'
import { ipcQueryOptions } from '@/renderer/data/query'
import { showActionToast } from '@/renderer/lib/background-action'
import { needsYouItems } from '@/renderer/pipeline/needs-you'
import { stageNameOf } from '@/utils/pipeline/stages'
import { openDecision } from '@/renderer/actions/decision/controller'
import { openReviewDialog } from '@/renderer/actions/gate/controller'
import { openSession } from '@/renderer/app/navigation'
import {
  FORCE_CONFIRM_LABEL,
  FORCE_DISPATCH_WARNING,
  copiedPathToast,
  copyPathFailedToast,
  discardPending,
  forceDispatchLead,
  forceDispatchPending,
  forceDispatchTitle,
  restartPending,
  ticketRef,
} from '@/renderer/pages/needs-you/copy'
import { dismissedKeys, visibleItems } from '@/renderer/pages/needs-you/dismissed'
import { dismissKeyOf } from '@/renderer/pages/needs-you/dismiss-key'
import {
  discardConfirm,
  discardToastOf,
  findHeld,
  findInterrupted,
  findLeftover,
  forceDispatchToastOf,
  intentOf,
  labelActionToastOf,
  overrideConfirm,
  overrideShownOf,
  overrideToastOf,
  refreshedToastOf,
  restartConfirm,
  restartToastOf,
  retryLinkToastOf,
  resumeAllDoneToast,
  resumeAllStep,
  resumeToastOf,
  secondaryIntentOf,
} from '@/renderer/pages/needs-you/model'
import type { NeedsYouIntent, ResumeTally } from '@/renderer/pages/needs-you/model'

function openUrl(url: string): void {
  window.open(url, '_blank')
}

function forceDispatchConfirm(number: number, contention: TickContention | null): ConfirmSpec {
  return {
    title: forceDispatchTitle(number),
    confirmLabel: FORCE_CONFIRM_LABEL,
    tone: 'destructive',
    description:
      contention === null ? undefined : (
        <>
          <p>{forceDispatchLead(number, contention.paths.length, contention.blocker, contention.blockerStage)}</p>
          <ul className="list-inside list-disc">
            {contention.paths.map((path) => (
              <li key={path} className="font-mono">
                {path}
              </li>
            ))}
          </ul>
          <p>{FORCE_DISPATCH_WARNING}</p>
        </>
      ),
  }
}

export function useNeedsYouActions(items: readonly NeedsYouItem[]) {
  const client = useQueryClient()
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const sessionListKey = ipcQueryOptions('session.list').queryKey

  const board = useActionMutation('board.refresh', {
    onResult: (fresh) => client.setQueryData(ipcQueryOptions('board.snapshot').queryKey, fresh),
  })

  async function refresh({ announce }: { readonly announce: boolean }): Promise<void> {
    const fresh = await board.perform({})
    if (fresh === 'unreachable') return
    await client.refetchQueries({ queryKey: sessionListKey })
    if (!announce) return
    const sessions = client.getQueryData<readonly HostedSessionSnapshot[]>(sessionListKey) ?? []
    showActionToast('board.refresh', refreshedToastOf(visibleItems(needsYouItems(fresh, new Date(), sessions), dismissedKeys()).length))
  }

  const restart = useActionMutation('stage.restart', {
    confirm: ({ id }) => restartConfirm(findInterrupted(items, id)),
    toast: {
      pending: ({ id }) => restartPending(findInterrupted(items, id)?.number ?? null),
      id: ({ id }) => `restart:${id}`,
      result: (result, { id }) => restartToastOf(findInterrupted(items, id)?.number ?? null, result),
    },
    invalidates: ['board.snapshot'],
  })

  const discard = useActionMutation('stage.discard', {
    confirm: ({ id }) => discardConfirm(findLeftover(items, id)),
    toast: {
      pending: ({ id }) => discardPending(findLeftover(items, id)?.number ?? null),
      id: ({ id }) => `discard:${id}`,
      result: (result, { id }) => discardToastOf(findLeftover(items, id)?.number ?? null, result),
    },
    invalidates: ['board.snapshot'],
  })

  const discardLeftover = useDiscardLeftover((path) => ticketRef(items.find((item) => item.kind === 'dispatch-failed' && item.record.leftover?.path === path)?.number ?? null))

  const override = useActionMutation('item.override', {
    confirm: ({ repoId, number, expected }) => overrideConfirm(overrideShownOf(items, repoId, number), stageNameOf(expected)),
    toast: {
      pending: ({ repoId, number }) => restartPending(Number(overrideShownOf(items, repoId, number))),
      id: ({ repoId, number }) => `override:${repoId}:${String(number)}`,
      result: (result, { repoId, number }) => overrideToastOf(overrideShownOf(items, repoId, number), result, new Date()),
    },
    invalidates: ['board.snapshot'],
  })

  const force = useActionMutation('held.forceDispatch', {
    confirm: ({ repoId, number }) => forceDispatchConfirm(number, findHeld(items, repoId, number)?.held.contention ?? null),
    toast: {
      pending: ({ number }) => forceDispatchPending(number),
      id: ({ repoId, number }) => `force-dispatch:${repoId}:${String(number)}`,
      result: (result, { number }) => forceDispatchToastOf(number, result),
    },
    invalidates: ['board.snapshot'],
  })

  const retryLink = useActionMutation('stack.retryLink', {
    toast: {
      id: ({ repoId, number }) => `retry-link:${repoId}:${String(number)}`,
      result: (result, { number }) => retryLinkToastOf(number, result),
    },
    invalidates: ['board.snapshot'],
  })

  const resume = useActionMutation('stage.resume')
  const labelAction = useActionMutation('item.action')

  async function resumeOne(id: string, number: number): Promise<void> {
    const result = await resume.perform({ id })
    if (result !== 'unreachable') showActionToast('stage.resume', resumeToastOf(number, result))
    void refresh({ announce: false })
  }

  async function resumeAll(entries: readonly { readonly id: string; readonly number: number }[]): Promise<void> {
    let tally: ResumeTally = { resumed: 0, attempted: 0, total: entries.length }
    for (const entry of entries) {
      const result = await resume.perform({ id: entry.id })
      if (result === 'unreachable') {
        void refresh({ announce: false })
        return
      }
      const step = resumeAllStep(tally, result, entry.number)
      if (step.kind === 'stop') {
        showActionToast('stage.resume', step.toast)
        void refresh({ announce: false })
        return
      }
      tally = step.tally
    }
    showActionToast('stage.resume', resumeAllDoneToast(tally))
    void refresh({ announce: false })
  }

  async function runLabel(key: string, intent: Extract<NeedsYouIntent, { readonly kind: 'label' }>): Promise<void> {
    setPendingKey(key)
    const result = await labelAction.perform(intent.input)
    setPendingKey((current) => (current === key ? null : current))
    if (result !== 'unreachable') showActionToast('item.action', labelActionToastOf(intent.action, intent.shown, result))
    void refresh({ announce: false })
  }

  async function copyPath(path: string, label: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(path)
      toast(copiedPathToast(label))
    } catch (error) {
      console.error('Failed to copy the worktree path', error)
      toast(copyPathFailedToast(path))
    }
  }

  function dispatch(intent: NeedsYouIntent | null, key: string): void {
    if (intent === null) return
    switch (intent.kind) {
      case 'url':
        openUrl(intent.url)
        return
      case 'session':
        openSession(intent.sessionKey)
        return
      case 'review-plan':
        openReviewDialog(intent.repoId, intent.number)
        return
      case 'decision':
        openDecision(intent.request)
        return
      case 'expand':
        return
      case 'resume':
        void resumeOne(intent.id, intent.number)
        return
      case 'resume-all':
        void resumeAll(intent.entries)
        return
      case 'restart':
        restart.request({ id: intent.id })
        return
      case 'discard':
        discard.request({ id: intent.id })
        return
      case 'discard-leftover':
        discardLeftover.request({ id: intent.repoId, path: intent.path })
        return
      case 'copy-path':
        void copyPath(intent.path, intent.label)
        return
      case 'force':
        force.request({ repoId: intent.repoId, number: intent.number })
        return
      case 'retry-link':
        retryLink.request({ repoId: intent.repoId, number: intent.number })
        return
      case 'label':
        void runLabel(key, intent)
        return
      case 'override':
        override.request(intent.input)
    }
  }

  const dialogs = (
    <>
      {restart.confirmDialog}
      {discard.confirmDialog}
      {discardLeftover.confirmDialog}
      {override.confirmDialog}
      {force.confirmDialog}
    </>
  )

  return {
    run: (item: NeedsYouItem) => dispatch(intentOf(item), dismissKeyOf(item)),
    runSecondary: (item: NeedsYouItem) => dispatch(secondaryIntentOf(item), dismissKeyOf(item)),
    refresh,
    refreshing: board.pending,
    pendingKey,
    dialogs,
  }
}
