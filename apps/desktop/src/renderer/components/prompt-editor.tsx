// DESIGN §3 Conversation — the inline editor an own prompt turns into; sending forks the session.
import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { EDIT_ATTACHMENTS_NOTE, EDIT_CANCEL, EDIT_EMPTY_TOOLTIP, EDIT_HELPER, EDIT_PROMPT_LABEL, EDIT_SEND, EDIT_SENDING } from '@/renderer/components/conversation-copy'

interface PromptEditorProps {
  readonly initialText: string
  readonly withAttachments: boolean
  /** Resolves to an error message, or `null` once the new session has opened. */
  readonly onSubmit: (text: string) => Promise<string | null>
  readonly onCancel: () => void
}

export function PromptEditor({ initialText, withAttachments, onSubmit, onCancel }: PromptEditorProps) {
  const [text, setText] = useState(initialText)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const empty = text.trim() === ''

  async function submit(): Promise<void> {
    if (empty || pending) return
    setPending(true)
    setError(null)
    const failure = await onSubmit(text)
    if (failure !== null) {
      setError(failure)
      setPending(false)
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Escape' && !pending) {
      event.preventDefault()
      onCancel()
    } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }

  return (
    <div data-slot="prompt-editor" className="flex flex-col gap-2 rounded-lg bg-muted px-3 py-2 text-foreground">
      <span className="text-meta font-medium text-foreground-secondary">{EDIT_PROMPT_LABEL}</span>
      <Textarea autoFocus value={text} readOnly={pending} aria-label={EDIT_PROMPT_LABEL} onChange={(event) => setText(event.target.value)} onKeyDown={handleKeyDown} className="bg-background" />
      <p className="text-meta text-foreground-secondary">{EDIT_HELPER}</p>
      {withAttachments ? <p className="text-meta text-foreground-secondary">{EDIT_ATTACHMENTS_NOTE}</p> : null}
      {error !== null ? <ErrorBanner message={error} /> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="small" onClick={onCancel} disabled={pending}>
          {EDIT_CANCEL}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <Button size="small" onClick={() => void submit()} disabled={empty || pending}>
                {pending ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : null}
                {pending ? EDIT_SENDING : EDIT_SEND}
              </Button>
            </span>
          </TooltipTrigger>
          {empty ? <TooltipContent>{EDIT_EMPTY_TOOLTIP}</TooltipContent> : null}
        </Tooltip>
      </div>
    </div>
  )
}
