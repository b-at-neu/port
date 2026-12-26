// The Tickets tab's setup check for the chosen team, with creating what is missing and the pull request automations advice.
import { useState } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { PageStates } from '@/renderer/components/page'
import { pageState } from '@/renderer/components/page-state'
import { StatusPill } from '@/renderer/components/status-pill'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { formatAgoSince } from '@/renderer/lib/time'
import {
  AUTOMATIONS_ADVICE,
  AUTOMATIONS_TITLE,
  CHECK_AGAIN,
  checkedAgo,
  CREATE_CONFIRM,
  createDescription,
  createMissingLabel,
  CREATING,
  createdToast,
  createTitle,
  FIX_IN_LINEAR,
  missingSummary,
  SECTION_TITLES,
  TICKETS_INVOKE_ERROR,
} from '@/renderer/pages/repositories/tickets-copy'
import { setupModel } from '@/renderer/pages/repositories/tickets-model'
import type { LinearSetupResult } from '@/types/linear'
import type { RepoId } from '@/utils/repos'

function warningsOf(result: LinearSetupResult): readonly string[] {
  return result.kind === 'unavailable' ? [] : result.warnings.map((warning) => warning.message)
}

export function LinearSetupSection({ repoId, team, offerCreate = true }: { readonly repoId: RepoId; readonly team: string; readonly offerCreate?: boolean }) {
  const query = useIpcQuery('linear.setup', { repoId, teamKey: team })
  const [failure, setFailure] = useState<string | null>(null)

  const reply = query.data
  const result = reply?.ok === true ? reply.result : null
  const model = result === null ? null : setupModel(result)
  const states = model?.creatable.states ?? []
  const names = [...states, ...(model?.creatable.labels ?? [])]
  const warnings = result === null ? [] : warningsOf(result)

  const create = useActionMutation('linear.createMissing', {
    confirm: () => ({ title: createTitle(states.length, names.length - states.length, team), description: createDescription(names, team), confirmLabel: CREATE_CONFIRM, tone: 'default' }),
    toast: {
      pending: CREATING,
      result: (result) => {
        if (!result.ok) return { tone: 'error', title: result.message, description: null, action: null, cancel: null }
        if (result.failure !== null) return { tone: 'error', title: result.failure.message, description: null, action: null, cancel: null }
        return { tone: 'success', title: createdToast(result.created, team), description: null, action: null, cancel: null }
      },
    },
    invalidates: ['linear.setup'],
    onResult: (result) => setFailure(!result.ok ? result.message : (result.failure?.message ?? null)),
  })

  return (
    <>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-small font-medium text-foreground">{SECTION_TITLES.setup}</h3>
          <Button variant="ghost" size="small" disabled={query.isFetching} onClick={() => void query.refetch()}>
            {CHECK_AGAIN}
          </Button>
        </div>
        <PageStates loading={<Skeleton className="h-8 w-full" />} state={pageState({ data: reply, status: query.status }, () => false)} errorMessage={TICKETS_INVOKE_ERROR} onRetry={() => void query.refetch()} empty={null}>
          {reply?.ok === false ? <ErrorBanner message={reply.message} /> : null}
          {model === null || result === null ? null : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <StatusPill status={model.pill.status} label={model.pill.label} />
                {result.kind === 'passed' ? <span className="text-small text-muted-foreground">{checkedAgo(formatAgoSince(result.checkedAt, new Date()))}</span> : null}
              </div>
              {model.problems.length === 0 ? null : (
                <ul className="flex flex-col gap-1 wrap-anywhere text-small text-foreground">
                  {model.problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              )}
              {names.length === 0 ? null : !offerCreate ? (
                <p className="text-small text-foreground">{missingSummary(states.length, names.length - states.length)}</p>
              ) : (
                <Button variant="outline" size="small" className="self-start" disabled={create.pending} onClick={() => create.request({ repoId, teamKey: team })}>
                  {createMissingLabel(names.length)}
                </Button>
              )}
              {failure === null ? null : <ErrorBanner message={failure} />}
              {model.needsLinear ? <p className="text-small text-muted-foreground">{FIX_IN_LINEAR}</p> : null}
              {create.confirmDialog}
            </div>
          )}
        </PageStates>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-small font-medium text-foreground">{AUTOMATIONS_TITLE}</h3>
        <p className="text-small text-muted-foreground">{AUTOMATIONS_ADVICE}</p>
        {warnings.map((warning) => (
          <p key={warning} className="text-small text-attention-dot">
            {warning}
          </p>
        ))}
      </section>
    </>
  )
}
