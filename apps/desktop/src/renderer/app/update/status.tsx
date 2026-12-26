// The Settings → Updates controls: the check button beside the version, the update banner and the error below it.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { exactTime } from '@/renderer/lib/time'
import { checkForUpdates, useUpdateCheckPending } from '@/renderer/app/update/actions'
import { UPDATE_CHECK_LABEL, UPDATE_RETRY_LABEL, UPDATE_UNAVAILABLE } from '@/renderer/app/update/copy'
import { UpdateBanner } from '@/renderer/app/update/banner'
import { downloadViewOf, statusOf } from '@/renderer/app/update/model'
import { useUpdateDownload } from '@/renderer/app/update/use-update-download'
import { useUpdateState } from '@/renderer/app/update/use-update-state'
import type { UpdateState } from '@/types/update'

function CheckedAgo({ state, ago }: { readonly state: UpdateState; readonly ago: string }) {
  if (state.kind !== 'up-to-date') return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="text-small text-muted-foreground">Checked {ago}</span>
      </TooltipTrigger>
      <TooltipContent>{exactTime(state.checkedAt)}</TooltipContent>
    </Tooltip>
  )
}

function CheckControlBody({ state }: { readonly state: UpdateState }) {
  const client = useQueryClient()
  const checkPending = useUpdateCheckPending()
  const download = useUpdateDownload().data
  const [now] = useState(() => Date.now())
  const view = statusOf(state, now)
  const downloadKind = view.release === null ? null : downloadViewOf(view.release, download).kind
  const busy = checkPending || view.kind === 'checking' || downloadKind === 'downloading' || downloadKind === 'restarting'
  const showText = view.kind !== 'available' && view.kind !== 'error'
  const showButton = (view.canCheck || view.kind === 'checking') && view.kind !== 'error'

  return (
    <div data-slot="update-check" data-state={view.kind} className="flex min-w-0 flex-wrap items-center gap-2 wrap-anywhere">
      {showText ? view.checkedAgo !== null ? <CheckedAgo state={state} ago={view.checkedAgo} /> : <span className="text-small tabular-nums text-foreground">{view.text}</span> : null}
      {showButton ? (
        <Button variant="outline" size="small" disabled={busy} onClick={() => void checkForUpdates(client)}>
          {checkPending || view.kind === 'checking' ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {UPDATE_CHECK_LABEL}
        </Button>
      ) : null}
    </div>
  )
}

export function UpdateCheckControl() {
  const query = useUpdateState()
  if (query.status === 'pending') return <Skeleton className="h-4 w-40" />
  if (query.status === 'error') return <p className="text-small text-muted-foreground">{UPDATE_UNAVAILABLE}</p>

  const { data: state } = query
  const key = state.kind === 'up-to-date' ? `${state.kind}-${state.checkedAt}` : state.kind
  return <CheckControlBody key={key} state={state} />
}

export function UpdateBannerSlot() {
  const state = useUpdateState().data
  const download = useUpdateDownload().data
  if (state?.kind !== 'available') return null
  return <UpdateBanner view={downloadViewOf(state.release, download)} release={state.release} current={state.current} />
}

export function UpdateErrorSlot() {
  const client = useQueryClient()
  const state = useUpdateState().data
  const [now] = useState(() => Date.now())
  if (state?.kind !== 'error') return null
  return (
    <div data-slot="update-error" className="min-w-0 pt-2 wrap-anywhere">
      <ErrorBanner message={statusOf(state, now).text} action={{ label: UPDATE_RETRY_LABEL, onClick: () => void checkForUpdates(client) }} />
    </div>
  )
}
