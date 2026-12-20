// "Switch to Linear…": save the key, choose a team, pass the setup check, then open the config PR.
import { useState } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/renderer/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { LinearKeySection } from '@/renderer/pages/repositories/linear-key-section'
import { LinearSetupSection } from '@/renderer/pages/repositories/linear-setup-section'
import { LinearTeamSection } from '@/renderer/pages/repositories/linear-team-section'
import { CONNECT_CONFIRM, connectDescription, connectTitle, connectToastOf, OPEN_CONFIG_PR, OPENING_PR, switchDialogTitle } from '@/renderer/pages/repositories/tickets-copy'
import { connectModel, teamChoice } from '@/renderer/pages/repositories/tickets-model'
import type { RepoId, ResolvedRepoConfig } from '@/utils/repos'

function openUrl(url: string): void {
  window.open(url, '_blank')
}

interface SwitchFlowProps {
  readonly config: ResolvedRepoConfig
  readonly repoId: RepoId
  readonly onClose: () => void
}

function SwitchFlow({ config, repoId, onClose }: SwitchFlowProps) {
  const [picked, setPicked] = useState<string | null>(null)
  const status = useIpcQuery('linear.status')
  const keyResolves = status.data?.source !== null && status.data?.source !== undefined
  const teams = useIpcQuery('linear.teams', undefined, { enabled: keyResolves })
  const list = teams.data?.ok === true ? teams.data.teams : []
  const team = keyResolves ? teamChoice(config, picked, list) : null
  const setup = useIpcQuery('linear.setup', { repoId, teamKey: team ?? undefined }, { enabled: team !== null })
  const setupResult = setup.data?.ok === true ? setup.data.result : undefined

  const connect = useActionMutation('linear.connect', {
    confirm: ({ teamKey }) => ({ title: connectTitle(config.repo, teamKey), description: connectDescription(config.branches.integration, teamKey), confirmLabel: CONNECT_CONFIRM, tone: 'default' }),
    toast: { pending: OPENING_PR, result: (result, { teamKey }) => connectToastOf(config.repo, teamKey, result, openUrl) },
    onResult: (result) => {
      if (result.kind === 'proposed' || result.kind === 'already-proposed' || result.kind === 'already-connected') onClose()
    },
  })
  const connection = team === null ? null : connectModel(config, team, setupResult)

  return (
    <div className="flex flex-col gap-6">
      <LinearKeySection />
      {keyResolves ? <LinearTeamSection team={team} onTeamChange={setPicked} /> : null}
      {team === null ? null : <LinearSetupSection repoId={repoId} team={team} />}
      {connection === null || team === null || connection.kind === 'hidden' ? null : (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="self-start">
              <Button disabled={connection.kind === 'disabled' || connect.pending} onClick={() => connect.request({ repoId, teamKey: team })}>
                {OPEN_CONFIG_PR}
              </Button>
            </span>
          </TooltipTrigger>
          {connection.kind === 'disabled' ? <TooltipContent>{connection.reason}</TooltipContent> : null}
        </Tooltip>
      )}
      {connect.confirmDialog}
    </div>
  )
}

interface LinearSwitchDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly config: ResolvedRepoConfig
  readonly repoId: RepoId
}

export function LinearSwitchDialog({ open, onOpenChange, config, repoId }: LinearSwitchDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-slot="linear-switch-dialog" className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{switchDialogTitle(config.repo)}</DialogTitle>
        </DialogHeader>
        {open ? <SwitchFlow config={config} repoId={repoId} onClose={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  )
}
