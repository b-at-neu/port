// The Backlog's New ticket entry point: the button, gated by the flow's availability, and the dialog that starts a Scope session.
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/renderer/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/renderer/components/ui/dialog'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { useIpcQuery } from '@/renderer/data/query'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { openSession } from '@/renderer/app/navigation'
import { adoptSession } from '@/renderer/session/actions'
import {
  NEW_TICKET_BUTTON,
  NEW_TICKET_CANCEL,
  NEW_TICKET_LABEL,
  NEW_TICKET_PLACEHOLDER,
  NEW_TICKET_START,
  NEW_TICKET_STARTING,
  NEW_TICKET_SUBJECT_MAX,
  NEW_TICKET_TITLE,
  newTicketDisabledCopy,
  newTicketReusedToast,
  newTicketStartFailed,
} from '@/renderer/pages/backlog/copy'
import type { RepoId } from '@/utils/repos'

interface NewTicketProps {
  readonly repoId: RepoId
  readonly repo: string
}

function subjectOf(text: string): string {
  const firstLine = text.trim().split('\n')[0] ?? ''
  return firstLine.slice(0, NEW_TICKET_SUBJECT_MAX)
}

function NewTicketDialog({ repoId, repo, onClose }: NewTicketProps & { readonly onClose: () => void }) {
  const [text, setText] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const start = useActionMutation('flow.start')

  async function handleStart(): Promise<void> {
    setFailure(null)
    const result = await start.perform({ repoId, flow: 'scope', target: { kind: 'main' }, subject: subjectOf(text), message: text.trim() })
    if (result === 'unreachable') return
    if (!result.ok) {
      setFailure(newTicketStartFailed(result.reason))
      return
    }
    adoptSession(result.snapshot)
    onClose()
    openSession(result.snapshot.sessionKey)
    if (result.reused) toast(newTicketReusedToast(repo))
  }

  return (
    <DialogContent data-slot="new-ticket-dialog">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (text.trim() !== '' && !start.pending) void handleStart()
        }}
      >
        <DialogHeader>
          <DialogTitle>{NEW_TICKET_TITLE}</DialogTitle>
        </DialogHeader>
        <label className="flex flex-col gap-1.5 text-small">
          {NEW_TICKET_LABEL}
          <Textarea value={text} onChange={(event) => setText(event.target.value)} placeholder={NEW_TICKET_PLACEHOLDER} readOnly={start.pending} rows={6} className="resize-none" />
        </label>
        {failure !== null ? <p className="text-meta text-destructive">{failure}</p> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {NEW_TICKET_CANCEL}
          </Button>
          <Button type="submit" disabled={text.trim() === '' || start.pending}>
            {start.pending ? NEW_TICKET_STARTING : NEW_TICKET_START}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

export function NewTicket({ repoId, repo }: NewTicketProps) {
  const availability = useIpcQuery('flow.availability', { repoId, flow: 'scope' }).data
  const [open, setOpen] = useState(false)

  if (availability === undefined || availability.kind === 'hidden') return null
  if (availability.kind === 'disabled') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0}>
            <Button variant="secondary" size="small" disabled>
              <Plus aria-hidden="true" className="size-3.5" />
              {NEW_TICKET_BUTTON}
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>{newTicketDisabledCopy(availability.reason)}</TooltipContent>
      </Tooltip>
    )
  }
  return (
    <>
      <Button variant="secondary" size="small" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" className="size-3.5" />
        {NEW_TICKET_BUTTON}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open ? <NewTicketDialog repoId={repoId} repo={repo} onClose={() => setOpen(false)} /> : null}
      </Dialog>
    </>
  )
}
