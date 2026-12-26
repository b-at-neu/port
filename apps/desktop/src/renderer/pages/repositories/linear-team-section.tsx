// The Linear team picker, shared by the Tickets tab and the adopt page.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { useIpcQuery } from '@/renderer/data/query'
import { CHOOSE_TEAM, NO_TEAMS, SECTION_TITLES, TEAM_LABEL, teamItem, TEAMS_TRUNCATED, TICKETS_INVOKE_ERROR, TRY_AGAIN } from '@/renderer/pages/repositories/tickets-copy'

interface LinearTeamSectionProps {
  readonly team: string | null
  readonly onTeamChange: (team: string) => void
  readonly hint?: string
}

export function LinearTeamSection({ team, onTeamChange, hint }: LinearTeamSectionProps) {
  const teams = useIpcQuery('linear.teams')
  return (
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
      ) : teams.data.teams.length === 0 ? (
        <p className="text-small text-muted-foreground">{NO_TEAMS}</p>
      ) : (
        <>
          <Select value={team ?? undefined} onValueChange={onTeamChange}>
            <SelectTrigger aria-label={TEAM_LABEL} className="w-72 max-w-full">
              <SelectValue placeholder={CHOOSE_TEAM} />
            </SelectTrigger>
            <SelectContent>
              {teams.data.teams.map((item) => (
                <SelectItem key={item.key} value={item.key}>
                  {teamItem(item.key, item.name)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hint === undefined ? null : <p className="text-meta text-muted-foreground">{hint}</p>}
          {teams.data.complete ? null : <p className="text-meta text-muted-foreground">{TEAMS_TRUNCATED}</p>}
        </>
      )}
    </section>
  )
}
