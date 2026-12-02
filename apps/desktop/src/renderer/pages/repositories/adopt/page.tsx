// The adopt page for an unmanaged repository: pre-filled from the inspection, one confirm, then a PR.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { ScreenBody } from '@/renderer/components/screen'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { AdoptConfirmBody } from '@/renderer/pages/repositories/adopt/confirm'
import { BranchesCard, CommandsCard, FeaturesCard, TicketsCard } from '@/renderer/pages/repositories/adopt/cards'
import {
  ADOPT_BUTTON,
  adoptingToast,
  adoptTitle,
  adoptToastOf,
  ADOPTING,
  ALREADY_MANAGED,
  CONFIRM_CREATE_AND_OPEN,
  CONFIRM_OPEN,
  FIX_FIELDS_FIRST,
  introOf,
  NO_GITHUB_ORIGIN,
  RESCAN,
  TRY_AGAIN,
} from '@/renderer/pages/repositories/adopt/copy'
import { confirmModel, draftOf, formOf } from '@/renderer/pages/repositories/adopt/model'
import type { AdoptDraft } from '@/renderer/pages/repositories/adopt/model'
import { problemCopy, REPO_INVOKE_ERROR } from '@/renderer/pages/repositories/copy'
import type { AdoptionInspection } from '@/types/adoption'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import type { RepoId, RepoProblem } from '@/utils/repos'

const TOTAL_LABELS = resolveDisplayVocabulary({ tracker: 'github' }).labels.length

function openUrl(url: string): void {
  window.open(url, '_blank')
}

interface AdoptFormProps {
  readonly inspection: AdoptionInspection
  readonly problem: RepoProblem
  readonly name: string
  readonly repoId: RepoId
  readonly onRetry: () => void
}

function AdoptFormView({ inspection, problem, name, repoId, onRetry }: AdoptFormProps) {
  const { prefill } = inspection
  const repo = prefill.repo ?? name
  const [draft, setDraft] = useState<AdoptDraft>(() => draftOf(prefill))
  const outcome = formOf(draft, prefill)

  const adopt = useActionMutation('repos.adopt', {
    confirm: ({ form }) => {
      const model = confirmModel(inspection.labels)
      return {
        title: adoptTitle(repo),
        description: <AdoptConfirmBody model={model} integration={form.integration} totalLabels={TOTAL_LABELS} />,
        confirmLabel: model.confirm === 'open' ? CONFIRM_OPEN : CONFIRM_CREATE_AND_OPEN,
        tone: 'default',
      }
    },
    toast: { pending: adoptingToast(repo), result: (result) => adoptToastOf(repo, result, openUrl) },
    invalidates: ['repos.inspectAdoption', 'repos.list'],
  })

  const blocked = !outcome.ok || adopt.pending
  const cards = { draft, problems: outcome.ok ? {} : outcome.problems, checkRows: outcome.ok ? [] : outcome.checkRows, repo: prefill.repo, onChange: setDraft }
  const reason = prefill.repo === null ? NO_GITHUB_ORIGIN : FIX_FIELDS_FIRST

  return (
    <div data-slot="adopt-page" className="flex flex-col gap-4">
      {prefill.repo === null ? <ErrorBanner message={NO_GITHUB_ORIGIN} /> : null}
      <div className="flex items-center justify-between gap-4">
        <p className="text-body text-foreground">{introOf(repo)}</p>
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <Button disabled={blocked} onClick={() => outcome.ok && adopt.request({ repoId, form: outcome.form })}>
                {adopt.pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                {adopt.pending ? ADOPTING : ADOPT_BUTTON}
              </Button>
            </span>
          </TooltipTrigger>
          {outcome.ok ? null : <TooltipContent>{reason}</TooltipContent>}
        </Tooltip>
      </div>
      {inspection.githubProblem === null ? null : (
        <div className="flex items-center gap-2">
          <p className="text-small text-attention-dot">{inspection.githubProblem}</p>
          <Button variant="ghost" size="small" onClick={onRetry}>
            {TRY_AGAIN}
          </Button>
        </div>
      )}
      {problem.kind === 'not-port-managed' && problem.carriedBy.length > 0 ? <p className="text-small text-attention-dot">{problemCopy(problem)}</p> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <BranchesCard {...cards} />
        <FeaturesCard {...cards} />
        <TicketsCard {...cards} />
        <CommandsCard {...cards} />
      </div>
      {adopt.confirmDialog}
    </div>
  )
}

function LoadingView() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-5 w-96" />
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="h-32 w-full" />
        ))}
      </div>
    </div>
  )
}

interface AdoptPageProps {
  readonly problem: RepoProblem
  readonly name: string
  readonly repoId: RepoId
}

export function AdoptPage({ problem, name, repoId }: AdoptPageProps) {
  const client = useQueryClient()
  const query = useIpcQuery('repos.inspectAdoption', { repoId })
  const retry = { label: TRY_AGAIN, onClick: () => void query.refetch() }
  const reply = query.data

  function rescan(): void {
    void client.invalidateQueries({ queryKey: ['repos.list'] })
    void query.refetch()
  }

  return (
    <ScreenBody variant="page">
      {reply === undefined ? (
        query.status === 'error' ? (
          <ErrorBanner message={REPO_INVOKE_ERROR} action={retry} />
        ) : (
          <LoadingView />
        )
      ) : !reply.ok ? (
        <ErrorBanner message={reply.message} action={retry} />
      ) : reply.inspection.status.kind !== 'unmanaged' ? (
        <ErrorBanner message={ALREADY_MANAGED} action={{ label: RESCAN, onClick: rescan }} />
      ) : (
        <AdoptFormView key={repoId} inspection={reply.inspection} problem={problem} name={name} repoId={repoId} onRetry={retry.onClick} />
      )}
    </ScreenBody>
  )
}
