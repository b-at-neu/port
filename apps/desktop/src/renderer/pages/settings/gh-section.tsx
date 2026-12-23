// The GitHub section: the port sign-in, the gh login, the shared rate limit, and each repository's last read.
import { Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { GithubSignIn } from '@/renderer/components/github-sign-in'
import { ReadinessStates } from '@/renderer/components/readiness-states'
import { SettingsRow } from '@/renderer/components/settings-section'
import { StatusPill } from '@/renderer/components/status-pill'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { formatAgoSince } from '@/renderer/lib/time'
import { ghStatusModel } from '@/renderer/pages/settings/gh-model'
import { connectionsDependencies } from '@/renderer/pages/settings/connections-model'
import {
  cardCheckError,
  checkedAgoLine,
  CHECKING_LABEL,
  GH_ROW_LABEL,
  GH_SIGNED_OUT_BANNER,
  GITHUB_API_NOTE,
  GITHUB_TITLE,
  NO_REPOSITORY_READ,
  RATE_LIMIT_ROW_LABEL,
  RATE_LIMITED_BANNER,
  RECHECK_LABEL,
  repoReadBanner,
  repoReadsLabel,
} from '@/renderer/pages/settings/copy'
import { STEP_LABEL } from '@/renderer/lib/setup-copy'
import { QuerySection } from '@/renderer/pages/settings/query-section'
import type { useConnectionOverview } from '@/renderer/app/use-connection-overview'
import type { PillStatus } from '@/types/components'

const TONE_PILL: Readonly<Record<'success' | 'attention' | 'danger' | 'idle', PillStatus>> = { success: 'success', attention: 'attention', danger: 'danger', idle: 'idle' }

interface GhSectionProps {
  readonly overview: ReturnType<typeof useConnectionOverview>
}

export function GhSection({ overview }: GhSectionProps) {
  const { lines, snapshot, gh, board, repos } = overview
  const refresh = useActionMutation('board.refresh')
  const github = lines.find((line) => line.key === 'github')
  const repositoryLines = lines.filter((line) => line.key.startsWith('repo:'))
  const dependencies = connectionsDependencies(board, repos)
  const retries = [() => refresh.perform({}), board.refetch, repos.refetch]

  const refreshButton = (
    <Button variant="outline" size="small" disabled={refresh.pending} onClick={() => void refresh.perform({ source: 'github' })}>
      {refresh.pending ? (
        <>
          <Loader2 aria-hidden="true" className="animate-spin" />
          {CHECKING_LABEL}
        </>
      ) : (
        RECHECK_LABEL
      )}
    </Button>
  )

  return (
    <>
      <SettingsRow label={STEP_LABEL['github-sign-in']}>
        <GithubSignIn />
      </SettingsRow>
      <QuerySection title={GITHUB_TITLE} query={gh} errorMessage={cardCheckError('gh')}>
      {(status) => {
        const model = ghStatusModel(status)
        const failingRepo = repositoryLines.find((line) => line.tone === 'danger' || line.tone === 'attention')
        const banner =
          status.kind === 'signed-out' ? (
            <ErrorBanner message={GH_SIGNED_OUT_BANNER} action={{ label: RECHECK_LABEL, onClick: () => void gh.refetch() }} className="mb-2" />
          ) : github?.tone === 'attention' ? (
            <ErrorBanner message={RATE_LIMITED_BANNER} action={{ label: RECHECK_LABEL, onClick: () => void refresh.perform({ source: 'github' }) }} className="mb-2" />
          ) : failingRepo !== undefined ? (
            <ErrorBanner message={repoReadBanner(failingRepo.label)} action={{ label: RECHECK_LABEL, onClick: () => void refresh.perform({ source: 'github' }) }} className="mb-2" />
          ) : null
        return (
          <>
            {banner}
            <SettingsRow label={GH_ROW_LABEL} helper={model.scopesLine ?? checkedAgoLine(formatAgoSince(status.checkedAt, new Date()))}>
              <StatusPill status={model.pillStatus} label={model.pillLabel} />
              {refreshButton}
            </SettingsRow>
            <ReadinessStates deps={dependencies} retries={retries} isEmpty={false} empty={null}>
              <SettingsRow label={RATE_LIMIT_ROW_LABEL} helper={GITHUB_API_NOTE}>
                {github !== undefined ? <StatusPill status={TONE_PILL[github.tone]} label={github.state} /> : null}
              </SettingsRow>
            </ReadinessStates>
            <ReadinessStates deps={dependencies} retries={retries} isEmpty={repositoryLines.length === 0} empty={<p className="py-3 text-small text-muted-foreground">{NO_REPOSITORY_READ}</p>}>
              {repositoryLines.map((line) => {
                const lastError = snapshot?.health.find((health) => `repo:${health.repoId}` === line.key)?.github.lastError ?? null
                return (
                  <SettingsRow
                    key={line.key}
                    label={repoReadsLabel(line.label)}
                    helper={
                      lastError !== null ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span tabIndex={0} className="block max-w-96 truncate rounded outline-none focus-visible:ring-2 focus-visible:ring-ring">
                              {lastError}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>{lastError}</TooltipContent>
                        </Tooltip>
                      ) : undefined
                    }
                  >
                    <StatusPill status={TONE_PILL[line.tone]} label={line.state} />
                  </SettingsRow>
                )
              })}
            </ReadinessStates>
          </>
        )
      }}
    </QuerySection>
    </>
  )
}
