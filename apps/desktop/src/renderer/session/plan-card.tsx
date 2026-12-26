// The ExitPlanMode card: the plan as markdown, a feedback textarea, and the operator's three decisions.
import { useState } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { ChoiceButton } from '@/renderer/components/primary-button'
import { feedbackPrimary } from '@/renderer/lib/primary-chord'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Markdown } from '@/renderer/components/markdown'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import { PLAN_APPROVE_ACCEPT_EDITS, PLAN_APPROVE_ASK, PLAN_EMPTY, PLAN_FEEDBACK_PLACEHOLDER, PLAN_HEADING, PLAN_KEEP_PLANNING, PLAN_SENDING, planAnswerFailed } from '@/renderer/session/copy'

interface PlanCardProps {
  readonly plan: string | null
  readonly sending: boolean
  readonly error: string | null
  readonly onApprove: (mode: 'default' | 'acceptEdits') => void
  readonly onKeepPlanning: (feedback: string) => void
}

export function PlanCard({ plan, sending, error, onApprove, onKeepPlanning }: PlanCardProps) {
  const [feedback, setFeedback] = useState('')
  const revising = feedbackPrimary(feedback) === 'revise'

  return (
    <div data-slot="plan-card" className="flex flex-col gap-3 min-w-0 wrap-break-word rounded-[10px] border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <PhaseDot tone={NEEDS_YOU_TONE} className="size-2 shrink-0" />
        <h3 className="min-w-0 text-body font-semibold">{PLAN_HEADING}</h3>
      </div>
      <div className="max-h-[60vh] overflow-y-auto rounded-md bg-muted p-3">{plan !== null && plan !== '' ? <Markdown source={plan} /> : <p className="text-small text-muted-foreground">{PLAN_EMPTY}</p>}</div>
      <Textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder={PLAN_FEEDBACK_PLACEHOLDER} disabled={sending} rows={2} className="resize-none" />
      {error !== null ? <p className="text-meta text-destructive">{planAnswerFailed(error)}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ChoiceButton primary={revising} size="small" disabled={feedback.trim() === '' || sending} onClick={() => onKeepPlanning(feedback.trim())}>
          {sending ? PLAN_SENDING : PLAN_KEEP_PLANNING}
        </ChoiceButton>
        <Button variant="outline" size="small" disabled={sending} onClick={() => onApprove('default')}>
          {PLAN_APPROVE_ASK}
        </Button>
        <ChoiceButton primary={!revising} size="small" disabled={sending} onClick={() => onApprove('acceptEdits')}>
          {PLAN_APPROVE_ACCEPT_EDITS}
        </ChoiceButton>
      </div>
    </div>
  )
}
