// The propose_release_notes card: the draft notes to edit and the operator's decisions. Publishing sends the edited text, never the agent's.
import { useState } from 'react'
import { ConfirmDialog } from '@/renderer/components/confirm-dialog'
import { ChoiceButton } from '@/renderer/components/primary-button'
import { feedbackPrimary } from '@/renderer/lib/primary-chord'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import {
  RELEASE_NOTES_ASK,
  RELEASE_NOTES_BLANK_TOOLTIP,
  RELEASE_NOTES_FEEDBACK_PLACEHOLDER,
  RELEASE_NOTES_LABEL,
  RELEASE_NOTES_SENDING,
  cardAnswerFailed,
  releaseNotesConfirmBody,
  releaseNotesConfirmTitle,
  releaseNotesHeading,
  releaseNotesPublish,
} from '@/renderer/session/copy'
import type { CardDecision } from '@/utils/flow/cards'
import type { ReleaseNotesInput } from '@/utils/release/notes'

interface ReleaseNotesCardProps {
  readonly input: ReleaseNotesInput
  /** The session subject, e.g. `v1.4.0`. */
  readonly subject: string
  readonly sending: boolean
  readonly error: string | null
  readonly onDecide: (decision: CardDecision) => void
}

export function ReleaseNotesCard({ input, subject, sending, error, onDecide }: ReleaseNotesCardProps) {
  const [notes, setNotes] = useState(input.notes)
  const [feedback, setFeedback] = useState('')
  const [confirming, setConfirming] = useState(false)
  const blank = notes.trim() === ''
  const revising = feedbackPrimary(feedback) === 'revise'

  return (
    <div data-slot="release-notes-card" className="flex min-w-0 flex-col gap-2 px-4 py-2 wrap-break-word">
      <h3 className="text-body font-semibold text-foreground">{releaseNotesHeading(subject)}</h3>
      <Textarea aria-label={RELEASE_NOTES_LABEL} value={notes} onChange={(event) => setNotes(event.target.value)} disabled={sending} rows={12} className="font-mono text-small" />
      <Textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder={RELEASE_NOTES_FEEDBACK_PLACEHOLDER} disabled={sending} rows={2} className="resize-none" />
      {error !== null ? <p className="text-meta text-destructive">{cardAnswerFailed(error)}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ChoiceButton primary={revising} size="small" disabled={feedback.trim() === '' || sending} onClick={() => onDecide({ kind: 'keep-editing', feedback: feedback.trim() })}>
          {sending ? RELEASE_NOTES_SENDING : RELEASE_NOTES_ASK}
        </ChoiceButton>
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <ChoiceButton primary={!revising} size="small" disabled={blank || sending} onClick={() => setConfirming(true)}>
                {releaseNotesPublish(subject)}
              </ChoiceButton>
            </span>
          </TooltipTrigger>
          {blank ? <TooltipContent>{RELEASE_NOTES_BLANK_TOOLTIP}</TooltipContent> : null}
        </Tooltip>
      </div>
      <ConfirmDialog
        open={confirming}
        title={releaseNotesConfirmTitle(subject)}
        description={releaseNotesConfirmBody(subject)}
        confirmLabel={releaseNotesPublish(subject)}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false)
          onDecide({ kind: 'publish', notes: notes.trim() })
        }}
      />
    </div>
  )
}
