// The strings of the plan review card a plan stage session raises with `present_plan`.
export const PLAN_REVIEW_HEADING = 'Review the plan'
export const PLAN_REVIEW_FEEDBACK_PLACEHOLDER = 'What should change in the plan?'
export const PLAN_REVIEW_APPROVE = 'Approve plan'
export const PLAN_REVIEW_REQUEST_CHANGES = 'Request changes'
export const PLAN_REVIEW_SENDING = 'Sending…'

export const planReviewReplanLabel = (model: string): string => `Replan with ${model}`
export const planReviewReplanTitle = (model: string): string => `Replan with ${model}?`
export function planReviewReplanBody(hasFeedback: boolean): string {
  const body = 'This plan is discarded and a new session starts from the ticket. You can do this once per ticket.'
  return hasFeedback ? `${body} Your feedback goes to the new session as the reason.` : body
}
