// The present_plan card: the plan as markdown, a feedback textarea, and Approve, Request changes or, once per ticket, a replan on a stronger model.
import { useState } from 'react'
import { ConfirmDialog } from '@/renderer/components/confirm-dialog'
import { ChoiceButton } from '@/renderer/components/primary-button'
import { feedbackPrimary } from '@/renderer/lib/primary-chord'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Markdown } from '@/renderer/components/markdown'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import { cardAnswerFailed } from '@/renderer/session/copy'
import { PLAN_REVIEW_APPROVE, PLAN_REVIEW_FEEDBACK_PLACEHOLDER, PLAN_REVIEW_HEADING, PLAN_REVIEW_REQUEST_CHANGES, PLAN_REVIEW_SENDING, planReviewReplanBody, planReviewReplanLabel, planReviewReplanTitle } from '@/renderer/session/plan-review-copy'
import type { CardDecision } from '@/utils/flow/cards'

interface PlanReviewCardProps {
  readonly plan: string
  /** The display name of the model a replan would run on; absent when the ticket may not be replanned. */
  readonly replanModel?: string
  readonly sending: boolean
  readonly error: string | null
  readonly onDecide: (decision: CardDecision) => void
}

export function PlanReviewCard({ plan, replanModel, sending, error, onDecide }: PlanReviewCardProps) {
  const [feedback, setFeedback] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [sent, setSent] = useState<CardDecision['kind'] | null>(null)
  const revising = feedbackPrimary(feedback) === 'revise'
  const reason = feedback.trim()

  function decide(decision: CardDecision): void {
    setSent(decision.kind)
    onDecide(decision)
  }

  function label(kind: CardDecision['kind'], idle: string): string {
    return sending && sent === kind ? PLAN_REVIEW_SENDING : idle
  }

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
        {replanModel === undefined ? null : (
          <ChoiceButton primary={false} size="small" disabled={sending} onClick={() => setConfirming(true)}>
            {label('replan', planReviewReplanLabel(replanModel))}
          </ChoiceButton>
        )}
        <ChoiceButton primary={revising} size="small" disabled={reason === '' || sending} onClick={() => decide({ kind: 'keep-editing', feedback: reason })}>
          {label('keep-editing', PLAN_REVIEW_REQUEST_CHANGES)}
        </ChoiceButton>
        <ChoiceButton primary={!revising} size="small" disabled={sending} onClick={() => decide({ kind: 'approve' })}>
          {label('approve', PLAN_REVIEW_APPROVE)}
        </ChoiceButton>
      </div>
      {replanModel === undefined ? null : (
        <ConfirmDialog
          open={confirming}
          tone="default"
          title={planReviewReplanTitle(replanModel)}
          description={planReviewReplanBody(reason !== '')}
          confirmLabel={planReviewReplanLabel(replanModel)}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false)
            decide({ kind: 'replan', ...(reason === '' ? {} : { reason }) })
          }}
        />
      )}
    </div>
  )
}
