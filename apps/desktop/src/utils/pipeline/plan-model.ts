// Pure: which model a stage runs on, and whether a ticket may still move from the light plan model to the plan model.
import type { Ticket } from '@/utils/pipeline/ticket'
import type { StageAgent } from '@/types/tick'
import type { ResolvedRepoConfig } from '@/utils/repos'

interface PlanModelParams {
  readonly models: ResolvedRepoConfig['models']
  readonly agent: StageAgent
  readonly labels: readonly string[]
  readonly replan: Ticket['replan']
}

export function planModelOf({ models, agent, labels, replan }: PlanModelParams): string {
  if (agent !== 'plan' || replan !== null || models.planLight === undefined) return models[agent]
  return labels.some((label) => label.toLowerCase() === 'bug') ? models.planLight : models.plan
}

interface CanReplanParams {
  readonly models: ResolvedRepoConfig['models']
  readonly model: string
  readonly replan: Ticket['replan']
}

/** `model` is the one the plan run is on: a ticket already on `models.plan` has nothing stronger to move to. */
export function canReplan({ models, model, replan }: CanReplanParams): boolean {
  return replan === null && model === models.planLight && models.planLight !== models.plan
}
