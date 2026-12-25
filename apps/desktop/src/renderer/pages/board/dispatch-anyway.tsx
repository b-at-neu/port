// Shared-files list and Dispatch anyway button for a contended tick hold.
import type { DispatchOwner } from '@/types/dispatch'
import type { TickHeld } from '@/types/tick'
import type { RepoId } from '@/utils/repos'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import {
  DISPATCH_ANYWAY_LABEL,
  FORCE_CONFIRM_LABEL,
  FORCE_DISPATCH_WARNING,
  NOT_RUNNING_REPO_REASON,
  SHARED_FILES_LABEL,
  forceDispatchLead,
  forceDispatchPending,
  forceDispatchTitle,
  forceDispatchedTitle,
  notHeldTitle,
  notOwnedTitle,
} from '@/renderer/pages/board/copy'

interface DispatchAnywayProps {
  readonly repoId: RepoId
  readonly number: number
  readonly held: TickHeld
  readonly owner: DispatchOwner
}

export function DispatchAnyway({ repoId, number, held, owner }: DispatchAnywayProps) {
  const force = useActionMutation('held.forceDispatch', {
    confirm: () => {
      const c = held.contention
      if (c === null) return null
      return {
        title: forceDispatchTitle(number),
        confirmLabel: FORCE_CONFIRM_LABEL,
        tone: 'destructive' as const,
        description: (
          <>
            <p>{forceDispatchLead(number, c.paths.length, c.blocker, c.blockerStage)}</p>
            <ul className="list-inside list-disc">
              {c.paths.map((path) => (
                <li key={path} className="font-mono">
                  {path}
                </li>
              ))}
            </ul>
            <p>{FORCE_DISPATCH_WARNING}</p>
          </>
        ),
      }
    },
    toast: {
      pending: forceDispatchPending(number),
      id: () => `force-dispatch:${repoId}:${String(number)}`,
      result: (result) => {
        switch (result.kind) {
          case 'ok':
            return { tone: 'success' as const, title: forceDispatchedTitle(number), description: null, action: null, cancel: null }
          case 'not-held':
            return { tone: 'info' as const, title: notHeldTitle(number), description: null, action: null, cancel: null }
          case 'not-owned':
            return { tone: 'error' as const, title: notOwnedTitle(number), description: null, action: null, cancel: null }
        }
      },
    },
    invalidates: ['board.snapshot'],
  })

  const { contention } = held
  if (contention === null) return null

  const disabled = owner !== 'app'
  const button = (
    <Button variant="secondary" size="small" disabled={disabled} onClick={() => force.request({ repoId, number })}>
      {DISPATCH_ANYWAY_LABEL}
    </Button>
  )

  return (
    <div className="flex flex-col gap-1">
      <p className="text-meta text-muted-foreground">{SHARED_FILES_LABEL}</p>
      <ul className="list-inside list-disc text-meta text-muted-foreground">
        {contention.paths.map((path) => (
          <li key={path} className="font-mono">
            {path}
          </li>
        ))}
      </ul>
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
      {force.confirmDialog}
    </div>
  )
}
