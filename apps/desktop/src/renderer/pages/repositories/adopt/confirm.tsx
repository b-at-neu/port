// The confirm dialog's body: what adoption creates now, the PR it opens, and what happens next.
import type { ConfirmModel, LinearPlan } from '@/renderer/pages/repositories/adopt/model'
import { alreadyThere, createdNow, createsLabels, createsStates, GITHUB_LABELS_TOO, inLinearNow, NEXT_STEPS, nothingInLinear, nothingToCreate, prLine, unknownLabels } from '@/renderer/pages/repositories/adopt/copy'
import { ADOPT_BRANCH } from '@/utils/adoption'

interface AdoptConfirmBodyProps {
  readonly model: ConfirmModel
  readonly linear: LinearPlan | null
  readonly integration: string
  readonly totalLabels: number
}

function InLinear({ plan }: { readonly plan: LinearPlan }) {
  const { create, existing, totals } = plan
  const nothing = create.states.length === 0 && create.labels.length === 0
  return (
    <section className="flex flex-col gap-0.5">
      <p className="font-medium">{inLinearNow(plan.team)}</p>
      {create.states.length === 0 ? null : <p className="text-foreground-secondary">{createsStates(create.states)}</p>}
      {create.labels.length === 0 ? null : <p className="text-foreground-secondary">{createsLabels(create.labels)}</p>}
      <p className="text-foreground-secondary">{nothing ? nothingInLinear(totals.states, totals.labels) : alreadyThere(existing)}</p>
    </section>
  )
}

export function AdoptConfirmBody({ model, linear, integration, totalLabels }: AdoptConfirmBodyProps) {
  const { labels } = model
  return (
    <div className="flex flex-col gap-3 text-left text-small text-foreground">
      {linear === null ? null : <InLinear plan={linear} />}
      <section className="flex flex-col gap-0.5">
        {labels.kind === 'create' ? (
          <>
            <p className="font-medium">{createdNow(labels.names.length)}</p>
            <p className="text-foreground-secondary">{labels.names.join(', ')}</p>
          </>
        ) : null}
        {labels.kind === 'none' ? <p>{nothingToCreate(totalLabels)}</p> : null}
        {labels.kind === 'unknown' ? <p>{unknownLabels(totalLabels)}</p> : null}
        {linear === null ? null : <p className="text-foreground-secondary">{GITHUB_LABELS_TOO}</p>}
      </section>
      <p>{prLine(integration, ADOPT_BRANCH)}</p>
      <p>{NEXT_STEPS}</p>
    </div>
  )
}
