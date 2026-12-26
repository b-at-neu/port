// The present_plan card: the plan as markdown, a feedback textarea, and Approve or Request changes.
import { useState } from 'react'
import { ChoiceButton } from '@/renderer/components/primary-button'
import { feedbackPrimary } from '@/renderer/lib/primary-chord'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Markdown } from '@/renderer/components/markdown'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import { cardAnswerFailed } from '@/renderer/session/copy'
import { PLAN_REVIEW_APPROVE, PLAN_REVIEW_FEEDBACK_PLACEHOLDER, PLAN_REVIEW_HEADING, PLAN_REVIEW_REQUEST_CHANGES, PLAN_REVIEW_SENDING } from '@/renderer/session/plan-review-copy'
import type { CardDecision } from '@/utils/flow/cards'

interface PlanReviewCardProps {
  readonly plan: string
  readonly sending: boolean
  readonly error: string | null
  readonly onDecide: (decision: CardDecision) => void
}

export function PlanReviewCard({ plan, sending, error, onDecide }: PlanReviewCardProps) {
  const [feedback, setFeedback] = useState('')
  const revising = feedbackPrimary(feedback) === 'revise'

  return (
    <div data-slot="plan-review-card" className="flex flex-col gap-3 min-w-0 wrap-break-word rounded-[10px] border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <PhaseDot tone={NEEDS_YOU_TONE} className="size-2 shrink-0" />
        <h3 className="min-w-0 text-body font-semibold">{PLAN_REVIEW_HEADING}</h3>
      </div>
      <div className="max-h-[60vh] overflow-y-auto rounded-md bg-muted p-3">
        <Markdown source={plan} />
      </div>
      <Textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder={PLAN_REVIEW_FEEDBACK_PLACEHOLDER} disabled={sending} rows={2} className="resize-none" />
      {error !== null ? <p className="text-meta text-destructive">{cardAnswerFailed(error)}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ChoiceButton primary={revising} size="small" disabled={feedback.trim() === '' || sending} onClick={() => onDecide({ kind: 'keep-editing', feedback: feedback.trim() })}>
          {sending && revising ? PLAN_REVIEW_SENDING : PLAN_REVIEW_REQUEST_CHANGES}
        </ChoiceButton>
        <ChoiceButton primary={!revising} size="small" disabled={sending} onClick={() => onDecide({ kind: 'approve' })}>
          {sending && !revising ? PLAN_REVIEW_SENDING : PLAN_REVIEW_APPROVE}
        </ChoiceButton>
      </div>
    </div>
  )
}
