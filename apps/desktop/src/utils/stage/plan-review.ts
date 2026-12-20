// The plan review card's input: the plan a plan stage session presents for approval. Pure and shared by both processes.
import { z } from 'zod'

export const planReviewShape = {
  plan: z.string().trim().min(1, 'The plan is empty.').describe('The full plan as markdown, exactly as it should be reviewed.'),
}

export const planReviewInput = z.object(planReviewShape)

export type PlanReviewInput = z.infer<typeof planReviewInput>
