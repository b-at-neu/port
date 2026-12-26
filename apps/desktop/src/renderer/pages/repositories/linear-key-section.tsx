// The Tickets tab's Linear API key: status, save, replace and remove.
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { PageStates } from '@/renderer/components/page'
import { pageState } from '@/renderer/components/page-state'
import { StatusPill } from '@/renderer/components/status-pill'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import {
  KEY_INPUT_LABEL,
  KEY_PLACEHOLDER,
  KEY_REMOVED,
  KEY_UNSTORABLE_TOOLTIP,
  REMOVE_KEY,
  REMOVE_KEY_DESCRIPTION,
  REMOVE_KEY_TITLE,
  REMOVING_KEY,
  REPLACE,
  REPLACE_KEY,
  SAVE_KEY,
  SAVED_IN_KEYRING,
  SAVING_KEY,
  savedToast,
  SECTION_TITLES,
  TICKETS_INVOKE_ERROR,
} from '@/renderer/pages/repositories/tickets-copy'
import { keyStatusModel } from '@/renderer/pages/repositories/tickets-model'

const INVALIDATES = ['linear.status', 'linear.teams', 'linear.setup'] as const

export function LinearKeySection({ compact = false }: { readonly compact?: boolean }) {
  const status = useIpcQuery('linear.status')
  const [draft, setDraft] = useState('')
  const [replacing, setReplacing] = useState(false)

  const save = useActionMutation('linear.save', {
    toast: {
      result: (result) =>
        result.ok
          ? { tone: 'success', title: savedToast(result.viewer.name, result.viewer.organization), description: null, action: null, cancel: null }
          : { tone: 'error', title: result.message, description: null, action: null, cancel: null },
    },
    invalidates: INVALIDATES,
    onResult: (result) => {
      if (!result.ok) return
      setDraft('')
      setReplacing(false)
    },
  })
  const remove = useActionMutation('linear.clear', {
    confirm: () => ({ title: REMOVE_KEY_TITLE, description: REMOVE_KEY_DESCRIPTION, confirmLabel: REMOVE_KEY, tone: 'destructive' }),
    toast: {
      pending: REMOVING_KEY,
      result: (result) => (result.ok ? { tone: 'success', title: KEY_REMOVED, description: null, action: null, cancel: null } : { tone: 'error', title: result.message, description: null, action: null, cancel: null }),
    },
    invalidates: INVALIDATES,
  })

  const model = status.data === undefined ? null : keyStatusModel(status.data)
  const stored = status.data?.source === 'stored'
  const showInput = model !== null && (!stored || replacing)
  const saved = compact && stored && !replacing

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-small font-medium text-foreground">{SECTION_TITLES.key}</h3>
      <PageStates
        loading={<Skeleton className="h-8 w-full" />}
        state={pageState({ data: status.data, status: status.status }, () => false)}
        errorMessage={TICKETS_INVOKE_ERROR}
        onRetry={() => void status.refetch()}
        empty={null}
      >
        {model === null ? null : saved ? (
          <div className="flex items-center gap-2">
            <span className="text-small text-foreground">{SAVED_IN_KEYRING}</span>
            <Button variant="ghost" size="small" onClick={() => setReplacing(true)}>
              {REPLACE}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <StatusPill status={model.pill.status} label={model.pill.label} />
              <span className="min-w-0 wrap-anywhere text-small text-muted-foreground">{model.body}</span>
            </div>
            {showInput ? (
              <form
                className="flex items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void save.perform({ apiKey: draft })
                }}
              >
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="min-w-0 flex-1">
                      <Input type="password" autoComplete="off" aria-label={KEY_INPUT_LABEL} placeholder={KEY_PLACEHOLDER} value={draft} disabled={!model.canSave} onChange={(event) => setDraft(event.target.value)} />
                    </span>
                  </TooltipTrigger>
                  {model.canSave ? null : <TooltipContent>{KEY_UNSTORABLE_TOOLTIP}</TooltipContent>}
                </Tooltip>
                <Button type="submit" disabled={!model.canSave || draft.trim() === '' || save.pending}>
                  {save.pending ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : null}
                  {save.pending ? SAVING_KEY : SAVE_KEY}
                </Button>
              </form>
            ) : null}
            {stored && !compact ? (
              <div className="flex items-center gap-2">
                {replacing ? null : (
                  <Button variant="outline" size="small" onClick={() => setReplacing(true)}>
                    {REPLACE_KEY}
                  </Button>
                )}
                <Button variant="ghost" size="small" disabled={remove.pending} onClick={() => remove.request(undefined)}>
                  {REMOVE_KEY}
                </Button>
              </div>
            ) : null}
            {remove.confirmDialog}
          </div>
        )}
      </PageStates>
    </section>
  )
}
