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
  CONFIRM_LINEAR,
  CONFIRM_OPEN,
  FIX_FIELDS_FIRST,
  GATE_COPY,
  introOf,
  NO_GITHUB_ORIGIN,
  RESCAN,
  TRY_AGAIN,
  unreachableTeam,
} from '@/renderer/pages/repositories/adopt/copy'
import { confirmModel, draftOf, formOf, linearGate, linearPlan, teamOf } from '@/renderer/pages/repositories/adopt/model'
import type { AdoptDraft, LinearGate } from '@/renderer/pages/repositories/adopt/model'
import { problemCopy, REPO_INVOKE_ERROR } from '@/renderer/pages/repositories/copy'
import type { AdoptionInspection } from '@/types/adoption'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import type { RepoId, RepoProblem } from '@/utils/repos'

const TOTAL_LABELS = resolveDisplayVocabulary({ tracker: 'github' }).labels.length

function openUrl(url: string): void {
  window.open(url, '_blank')
}

function gateReason(reason: Extract<LinearGate, { kind: 'blocked' }>['reason'], team: string | null): string {
  return reason === 'unreachable' ? unreachableTeam(team ?? '') : GATE_COPY[reason]
}

interface AdoptFormProps {
  readonly inspection: AdoptionInspection
  readonly problem: RepoProblem
  readonly name: string
  readonly repoId: RepoId
  readonly seedTeam: string | null
  readonly onRetry: () => void
}

const CONFIRM_LABELS = { 'create-and-open': CONFIRM_CREATE_AND_OPEN, open: CONFIRM_OPEN, linear: CONFIRM_LINEAR } as const

function AdoptFormView({ inspection, problem, name, repoId, seedTeam, onRetry }: AdoptFormProps) {
  const { prefill } = inspection
  const repo = prefill.repo ?? name
  const [draft, setDraft] = useState<AdoptDraft>(() => draftOf(prefill, seedTeam))
  const linear = draft.tracker === 'linear'

  const status = useIpcQuery('linear.status', undefined, { enabled: linear })
  const keyResolves = linear && status.data?.source !== null && status.data?.source !== undefined
  const teams = useIpcQuery('linear.teams', undefined, { enabled: keyResolves })
  const team = linear && keyResolves ? teamOf(draft, teams.data?.ok === true ? teams.data.teams : []) : null
  const setup = useIpcQuery('linear.setup', { repoId, teamKey: team ?? undefined }, { enabled: team !== null })
  const gate: LinearGate = linear ? linearGate({ keyResolves, team, reply: setup.data }) : { kind: 'ready' }
  const outcome = formOf({ ...draft, team }, prefill)

  const adopt = useActionMutation('repos.adopt', {
    confirm: ({ form }) => {
      const model = confirmModel(inspection.labels, draft.tracker)
      const plan = linear && setup.data?.ok === true ? linearPlan(setup.data.result) : null
      return {
        title: adoptTitle(repo),
        description: <AdoptConfirmBody model={model} linear={plan} integration={form.integration} totalLabels={TOTAL_LABELS} />,
        confirmLabel: CONFIRM_LABELS[model.confirm],
        tone: 'default',
      }
    },
    toast: { pending: adoptingToast(repo), result: (result) => adoptToastOf(repo, result, openUrl) },
    invalidates: ['repos.inspectAdoption', 'repos.list', 'linear.setup'],
  })

  const blocked = !outcome.ok || gate.kind === 'blocked' || adopt.pending
  const cards = { draft, problems: outcome.ok ? {} : outcome.problems, checkRows: outcome.ok ? [] : outcome.checkRows, repo: prefill.repo, repoId, team, keyResolves, onChange: setDraft }
  const reason = prefill.repo === null ? NO_GITHUB_ORIGIN : gate.kind === 'blocked' ? gateReason(gate.reason, team) : FIX_FIELDS_FIRST

  return (
    <div data-slot="adopt-page" className="flex min-w-0 flex-col gap-4 wrap-anywhere">
      {prefill.repo === null ? <ErrorBanner message={NO_GITHUB_ORIGIN} /> : null}
      <div className="flex items-center justify-between gap-4">
        <p className="min-w-0 text-body text-foreground">{introOf(repo)}</p>
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <Button disabled={blocked} onClick={() => outcome.ok && adopt.request({ repoId, form: outcome.form })}>
                {adopt.pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                {adopt.pending ? ADOPTING : ADOPT_BUTTON}
              </Button>
            </span>
          </TooltipTrigger>
          {outcome.ok && gate.kind === 'ready' ? null : <TooltipContent>{reason}</TooltipContent>}
        </Tooltip>
      </div>
      {inspection.githubProblem === null ? null : (
        <div className="flex items-center gap-2">
          <p className="min-w-0 text-small text-attention-dot">{inspection.githubProblem}</p>
          <Button variant="ghost" size="small" onClick={onRetry}>
            {TRY_AGAIN}
          </Button>
        </div>
      )}
      {problem.kind === 'not-port-managed' && problem.carriedBy.length > 0 ? <p className="text-small text-attention-dot">{problemCopy(problem)}</p> : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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
  readonly team: string | null
}

export function AdoptPage({ problem, name, repoId, team }: AdoptPageProps) {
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
        <AdoptFormView key={`${repoId}:${team ?? ''}`} inspection={reply.inspection} problem={problem} name={name} repoId={repoId} seedTeam={team} onRetry={retry.onClick} />
      )}
    </ScreenBody>
  )
}
