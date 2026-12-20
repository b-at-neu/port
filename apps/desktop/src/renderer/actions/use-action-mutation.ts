import { createElement, useState } from 'react'
import type { ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ActionInput, ActionOutput, MutationName, QueryName } from '@/types/ipc'
import { perform } from '@/renderer/data/perform'
import type { ActionToastSpec } from '@/renderer/data/perform'
import { ConfirmDialog } from '@/renderer/components/confirm-dialog'
import type { ConfirmSpec } from '@/renderer/components/confirm-dialog'

interface ActionMutationOptions<N extends MutationName> {
  readonly confirm?: (input: ActionInput<N>) => ConfirmSpec | null
  readonly toast?: ActionToastSpec<N>
  readonly invalidates?: readonly QueryName[]
  readonly onResult?: (output: ActionOutput<N>, input: ActionInput<N>) => void
  /** Fires when the write actually begins, after any confirm. */
  readonly onStart?: (input: ActionInput<N>) => void
  /** Fires when the write ends, including as `'unreachable'`. */
  readonly onSettled?: (output: ActionOutput<N> | 'unreachable', input: ActionInput<N>) => void
}

interface Requested<N extends MutationName> {
  readonly input: ActionInput<N>
  readonly spec: ConfirmSpec
  readonly open: boolean
}

/** Every write button's one path. The caller renders `confirmDialog` once; request and perform are event-handler calls only. A `confirm` that returns `null` runs without asking. */
export function useActionMutation<N extends MutationName>(name: N, options: ActionMutationOptions<N> = {}) {
  const client = useQueryClient()
  const [requested, setRequested] = useState<Requested<N> | null>(null)
  const mutation = useMutation<ActionOutput<N> | 'unreachable', Error, ActionInput<N>>({
    mutationFn: (input) => perform({ name, input, toast: options.toast, invalidates: options.invalidates }, { client }),
  })

  async function run(input: ActionInput<N>): Promise<ActionOutput<N> | 'unreachable'> {
    options.onStart?.(input)
    const result = await mutation.mutateAsync(input)
    if (result !== 'unreachable') options.onResult?.(result, input)
    options.onSettled?.(result, input)
    return result
  }

  function request(input: ActionInput<N>): void {
    const spec = options.confirm?.(input) ?? null
    if (spec === null) void run(input)
    else setRequested({ input, spec, open: true })
  }

  function close(): void {
    setRequested((current) => (current === null ? null : { ...current, open: false }))
  }

  const confirmDialog: ReactNode =
    requested === null
      ? null
      : createElement(ConfirmDialog, {
          ...requested.spec,
          open: requested.open,
          onCancel: close,
          onConfirm: () => {
            close()
            void run(requested.input)
          },
        })

  return { request, perform: run, pending: mutation.isPending, pendingInput: mutation.isPending ? (mutation.variables ?? null) : null, confirmDialog }
}
