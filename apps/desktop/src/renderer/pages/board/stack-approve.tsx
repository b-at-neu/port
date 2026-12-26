// The Stack on #N button for a stackable tick hold.
import type { DispatchOwner } from '@/types/dispatch'
import type { TickHeld } from '@/types/tick'
import type { RepoId } from '@/utils/repos'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import {
  INTEGRATION_BRANCH_FALLBACK,
  NOT_RUNNING_REPO_REASON,
  stackApproveLabel,
  stackApproveLead,
  stackApproveNote,
  stackApprovePending,
  stackApproveTitle,
  stackApprovedTitle,
  stackBaseTakenTitle,
  stackNotHeldTitle,
  stackNotOwnedTitle,
} from '@/renderer/pages/board/copy'

interface StackApproveProps {
  readonly repoId: RepoId
  readonly number: number
  readonly held: TickHeld
  readonly owner: DispatchOwner
}

export function StackApprove({ repoId, number, held, owner }: StackApproveProps) {
  const repos = useIpcQuery('repos.list')
  const entry = repos.data?.ok === true ? repos.data.repositories.find((candidate) => candidate.id === repoId) : undefined
  const integration = entry !== undefined && 'config' in entry ? entry.config.branches.integration : INTEGRATION_BRANCH_FALLBACK
  const base = held.recommend?.base ?? null

  const approve = useActionMutation('held.approveStack', {
    confirm: (input) => ({
      title: stackApproveTitle(number, input.base),
      confirmLabel: stackApproveLabel(input.base),
      tone: 'default' as const,
      description: (
        <>
          <p>{stackApproveLead(number, input.base, integration)}</p>
          <p>{stackApproveNote(input.base)}</p>
        </>
      ),
    }),
    toast: {
      pending: stackApprovePending(number),
      id: () => `approve-stack:${repoId}:${String(number)}`,
      result: (result, input) => {
        switch (result.kind) {
          case 'ok':
            return { tone: 'success' as const, title: stackApprovedTitle(number, input.base), description: null, action: null, cancel: null }
          case 'not-held':
            return { tone: 'info' as const, title: stackNotHeldTitle(number, input.base), description: null, action: null, cancel: null }
          case 'base-taken':
            return { tone: 'info' as const, title: stackBaseTakenTitle(number, input.base), description: null, action: null, cancel: null }
          case 'not-owned':
            return { tone: 'error' as const, title: stackNotOwnedTitle(number), description: null, action: null, cancel: null }
        }
      },
    },
    invalidates: ['board.snapshot'],
  })

  if (base === null) return null

  const disabled = owner !== 'app'
  const button = (
    <Button variant="secondary" size="small" disabled={disabled} onClick={() => approve.request({ repoId, number, base })}>
      {stackApproveLabel(base)}
    </Button>
  )

  return (
    <div className="flex flex-col items-start gap-1">
      {disabled ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span>{button}</span>
          </TooltipTrigger>
          <TooltipContent>{NOT_RUNNING_REPO_REASON}</TooltipContent>
        </Tooltip>
      ) : (
        button
      )}
      {approve.confirmDialog}
    </div>
  )
}
