// The confirm dialog's body: what adoption creates now, the PR it opens, and what happens next.
import type { ConfirmModel } from '@/renderer/pages/repositories/adopt/model'
import { createdNow, NEXT_STEPS, nothingToCreate, prLine, unknownLabels } from '@/renderer/pages/repositories/adopt/copy'
import { ADOPT_BRANCH } from '@/utils/adoption'

interface AdoptConfirmBodyProps {
  readonly model: ConfirmModel
  readonly integration: string
  readonly totalLabels: number
}

export function AdoptConfirmBody({ model, integration, totalLabels }: AdoptConfirmBodyProps) {
  const { labels } = model
  return (
    <div className="flex flex-col gap-3 text-left text-small text-foreground">
      <section className="flex flex-col gap-0.5">
        {labels.kind === 'create' ? (
          <>
            <p className="font-medium">{createdNow(labels.names.length)}</p>
            <p className="text-foreground-secondary">{labels.names.join(', ')}</p>
          </>
        ) : null}
        {labels.kind === 'none' ? <p>{nothingToCreate(totalLabels)}</p> : null}
        {labels.kind === 'unknown' ? <p>{unknownLabels(totalLabels)}</p> : null}
      </section>
      <p>{prLine(integration, ADOPT_BRANCH)}</p>
      <p>{NEXT_STEPS}</p>
    </div>
  )
}
