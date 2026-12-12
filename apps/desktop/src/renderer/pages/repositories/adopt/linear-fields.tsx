// The Linear half of the Tickets card: key, team and the setup check, reusing the Tickets tab's sections.
import { LinearKeySection } from '@/renderer/pages/repositories/linear-key-section'
import { LinearSetupSection } from '@/renderer/pages/repositories/linear-setup-section'
import { LinearTeamSection } from '@/renderer/pages/repositories/linear-team-section'
import { ticketKeyHint } from '@/renderer/pages/repositories/adopt/copy'
import type { RepoId } from '@/utils/repos'

interface LinearFieldsProps {
  readonly repoId: RepoId
  readonly team: string | null
  readonly onTeamChange: (team: string) => void
  readonly keyResolves: boolean
}

export function LinearFields({ repoId, team, onTeamChange, keyResolves }: LinearFieldsProps) {
  return (
    <>
      <LinearKeySection compact />
      {keyResolves ? <LinearTeamSection team={team} onTeamChange={onTeamChange} hint={ticketKeyHint(team)} /> : null}
      {team === null || !keyResolves ? null : <LinearSetupSection repoId={repoId} team={team} offerCreate={false} />}
    </>
  )
}
