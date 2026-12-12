// The propose_release_notes card: the draft notes to edit, the guide's pre-publish checks to tick, and the operator's decisions. Publishing sends the edited text, never the agent's.
import { useState } from 'react'
import { ConfirmDialog } from '@/renderer/components/confirm-dialog'
import { Button } from '@/renderer/components/ui/button'
import { Checkbox } from '@/renderer/components/ui/checkbox'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import {
  RELEASE_NOTES_ASK,
  RELEASE_NOTES_BLANK_TOOLTIP,
  RELEASE_NOTES_CHECKS_HEADING,
  RELEASE_NOTES_CHECKS_TOOLTIP,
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
  const [ticked, setTicked] = useState<readonly string[]>([])
  const [feedback, setFeedback] = useState('')
  const [confirming, setConfirming] = useState(false)
  const blank = notes.trim() === ''
  const unchecked = input.checks.some((check) => !ticked.includes(check))
  const tooltip = blank ? RELEASE_NOTES_BLANK_TOOLTIP : unchecked ? RELEASE_NOTES_CHECKS_TOOLTIP : null

  const toggle = (check: string, on: boolean): void => setTicked((current) => (on ? [...current, check] : current.filter((entry) => entry !== check)))

  return (
    <div data-slot="release-notes-card" className="flex flex-col gap-2 px-4 py-2">
      <h3 className="text-body font-semibold text-foreground">{releaseNotesHeading(subject)}</h3>
      <Textarea aria-label={RELEASE_NOTES_LABEL} value={notes} onChange={(event) => setNotes(event.target.value)} disabled={sending} rows={12} className="font-mono text-small" />
      {input.checks.length > 0 ? (
        <section className="flex flex-col gap-1.5">
          <h4 className="text-meta font-semibold text-muted-foreground">{RELEASE_NOTES_CHECKS_HEADING}</h4>
          {input.checks.map((check) => (
            <label key={check} className="flex items-start gap-2 text-body text-foreground">
              <Checkbox checked={ticked.includes(check)} disabled={sending} onCheckedChange={(state) => toggle(check, state === true)} className="mt-0.5" />
              {check}
            </label>
          ))}
        </section>
      ) : null}
      <Textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder={RELEASE_NOTES_FEEDBACK_PLACEHOLDER} disabled={sending} rows={2} className="resize-none" />
      {error !== null ? <p className="text-meta text-destructive">{cardAnswerFailed(error)}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="outline" size="small" disabled={feedback.trim() === '' || sending} onClick={() => onDecide({ kind: 'keep-editing', feedback: feedback.trim() })}>
          {sending ? RELEASE_NOTES_SENDING : RELEASE_NOTES_ASK}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <Button size="small" disabled={tooltip !== null || sending} onClick={() => setConfirming(true)}>
                {releaseNotesPublish(subject)}
              </Button>
            </span>
          </TooltipTrigger>
          {tooltip === null ? null : <TooltipContent>{tooltip}</TooltipContent>}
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
