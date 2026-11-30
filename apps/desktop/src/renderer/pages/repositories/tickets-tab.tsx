// The repo page's Tickets tab: save the Linear key, choose a team, pass the setup check, then open the config PR.
import { Button } from '@/renderer/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { LinearKeySection } from '@/renderer/pages/repositories/linear-key-section'
import { LinearSetupSection } from '@/renderer/pages/repositories/linear-setup-section'
import {
  CHOOSE_TEAM,
  CONNECT_CONFIRM,
  connectDescription,
  connectedLine,
  connectTitle,
  connectToastOf,
  NO_TEAMS,
  OPEN_CONFIG_PR,
  OPENING_PR,
  SECTION_TITLES,
  TEAM_LABEL,
  teamItem,
  TEAMS_TRUNCATED,
  TICKETS_INVOKE_ERROR,
  TRY_AGAIN,
  trackerSummary,
} from '@/renderer/pages/repositories/tickets-copy'
import { connectModel, teamChoice } from '@/renderer/pages/repositories/tickets-model'
import type { RepoId, ResolvedRepoConfig } from '@/utils/repos'

function openUrl(url: string): void {
  window.open(url, '_blank')
}

interface TicketsTabProps {
  readonly config: ResolvedRepoConfig
  readonly repoId: RepoId
  readonly team: string | null | undefined
  readonly onTeamChange: (team: string) => void
}

export function TicketsTab({ config, repoId, team: searchTeam, onTeamChange }: TicketsTabProps) {
  const status = useIpcQuery('linear.status')
  const keyResolves = status.data?.source !== null && status.data?.source !== undefined
  const teams = useIpcQuery('linear.teams', undefined, { enabled: keyResolves })
  const list = teams.data?.ok === true ? teams.data.teams : []
  const team = keyResolves ? teamChoice(config, searchTeam, list) : null
  const setup = useIpcQuery('linear.setup', { repoId, teamKey: team ?? undefined }, { enabled: team !== null })
  const setupResult = setup.data?.ok === true ? setup.data.result : undefined

  const connect = useActionMutation('linear.connect', {
    confirm: ({ teamKey }) => ({ title: connectTitle(config.repo, teamKey), description: connectDescription(config.branches.integration, teamKey), confirmLabel: CONNECT_CONFIRM, tone: 'default' }),
    toast: { pending: OPENING_PR, result: (result, { teamKey }) => connectToastOf(config.repo, teamKey, result, openUrl) },
  })
  const connection = team === null ? null : connectModel(config, team, setupResult)

  return (
    <div className="flex flex-col gap-6 p-4">
      <section className="flex flex-col gap-2">
        <h3 className="text-small font-medium text-foreground">{SECTION_TITLES.summary}</h3>
        <p className="text-small text-foreground">{trackerSummary(config.repo, config.tracker, config.ticketPrefix)}</p>
      </section>
      <LinearKeySection />
      {keyResolves ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-small font-medium text-foreground">{SECTION_TITLES.team}</h3>
          {teams.data === undefined ? (
            teams.status === 'error' ? (
              <ErrorBanner message={TICKETS_INVOKE_ERROR} action={{ label: TRY_AGAIN, onClick: () => void teams.refetch() }} />
            ) : (
              <Skeleton className="h-8 w-full" />
            )
          ) : !teams.data.ok ? (
            <ErrorBanner message={teams.data.message} action={{ label: TRY_AGAIN, onClick: () => void teams.refetch() }} />
          ) : list.length === 0 ? (
            <p className="text-small text-muted-foreground">{NO_TEAMS}</p>
          ) : (
            <>
              <Select value={team ?? undefined} onValueChange={onTeamChange}>
                <SelectTrigger aria-label={TEAM_LABEL} className="w-72">
                  <SelectValue placeholder={CHOOSE_TEAM} />
                </SelectTrigger>
                <SelectContent>
                  {list.map((item) => (
                    <SelectItem key={item.key} value={item.key}>
                      {teamItem(item.key, item.name)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {teams.data.complete ? null : <p className="text-meta text-muted-foreground">{TEAMS_TRUNCATED}</p>}
            </>
          )}
        </section>
      ) : null}
      {team === null ? null : <LinearSetupSection repoId={repoId} team={team} />}
      {connection === null || team === null ? null : (
        <section className="flex flex-col gap-2">
          <h3 className="text-small font-medium text-foreground">{SECTION_TITLES.connect}</h3>
          {connection.kind === 'hidden' ? (
            <p className="text-small text-foreground">{connectedLine(team)}</p>
          ) : (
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
        </section>
      )}
    </div>
  )
}
