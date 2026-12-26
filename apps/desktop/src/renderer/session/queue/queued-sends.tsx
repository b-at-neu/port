// The messages port is holding until the running turn ends — one chip each, above the composer, editable or withdrawable until delivered.
import { useState } from 'react'
import { Pencil, X } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import type { QueuedSend } from '@/types/send-queue'
import { draftFor, setDraft } from '@/renderer/session/drafts'
import { sendErrorOf } from '@/renderer/session/model'
import { queueToast } from '@/renderer/session/outcomes'
import { attachmentCount, QUEUED_CANCEL_TOOLTIP, QUEUED_DISCARD, QUEUED_EDIT_LABEL, QUEUED_EDIT_TOOLTIP, QUEUED_SAVE, QUEUED_TAG } from '@/renderer/session/queue/copy'

interface ChipProps {
  readonly sessionKey: SessionKey
  readonly send: QueuedSend
  readonly inStage: boolean
}

function QueuedChip({ sessionKey, send, inStage }: ChipProps) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(send.text)
  const blocked = sendErrorOf('blocked-command', inStage)
  const cancel = useActionMutation('session.queueCancel', { toast: { result: (result) => queueToast(result, blocked) } })
  const edit = useActionMutation('session.queueEdit', { toast: { result: (result) => queueToast(result, blocked) } })
  const canSave = text.trim() !== '' && !edit.pending

  async function save(): Promise<void> {
    if (!canSave) return
    const result = await edit.perform({ sessionKey, queueId: send.id, text })
    if (result === 'unreachable') return
    if (result.ok) {
      setEditing(false)
      return
    }
    if (result.kind === 'not-queued') {
      if (draftFor(sessionKey) === '') setDraft(sessionKey, text.trim())
      setEditing(false)
    }
  }

  function discard(): void {
    setText(send.text)
    setEditing(false)
  }

  if (editing) {
    return (
      <div data-slot="queued-send-edit" className="flex min-w-0 shrink-0 flex-col gap-2 rounded-lg border border-border bg-card p-2">
        <Textarea
          autoFocus
          aria-label={QUEUED_EDIT_LABEL}
          value={text}
          rows={2}
          className="resize-none"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              discard()
            } else if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              void save()
            }
          }}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="small" onClick={discard}>
            {QUEUED_DISCARD}
          </Button>
          <Button size="small" disabled={!canSave} onClick={() => void save()}>
            {QUEUED_SAVE}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div data-slot="queued-send" className="flex h-9 min-w-0 shrink-0 items-center gap-2 rounded-lg border border-border px-2 text-small">
      <span className="shrink-0 rounded bg-muted px-1 text-meta text-muted-foreground">{QUEUED_TAG}</span>
      <span className="min-w-0 flex-1 truncate" title={send.text}>
        {send.text}
      </span>
      {send.attachmentNames.length > 0 ? <span className="shrink-0 text-meta text-muted-foreground">{attachmentCount(send.attachmentNames.length)}</span> : null}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={QUEUED_EDIT_TOOLTIP} onClick={() => setEditing(true)}>
            <Pencil aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{QUEUED_EDIT_TOOLTIP}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={QUEUED_CANCEL_TOOLTIP} disabled={cancel.pending} onClick={() => void cancel.perform({ sessionKey, queueId: send.id })}>
            <X aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{QUEUED_CANCEL_TOOLTIP}</TooltipContent>
      </Tooltip>
    </div>
  )
}

export function QueuedSends({ snapshot }: { readonly snapshot: HostedSessionSnapshot }) {
  if (snapshot.queuedSends.length === 0) return null
  return (
    <div className="flex max-h-40 min-w-0 shrink-0 flex-col gap-1 overflow-y-auto">
      {snapshot.queuedSends.map((send) => (
        <QueuedChip key={send.id} sessionKey={snapshot.sessionKey} send={send} inStage={snapshot.stage !== null} />
      ))}
    </div>
  )
}
