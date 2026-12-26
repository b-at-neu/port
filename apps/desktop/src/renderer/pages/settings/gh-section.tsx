// The GitHub section: the port sign-in, acts-as identity, token service, gh CLI, the shared rate limit, and each repository's last read.
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { Button } from '@/renderer/components/ui/button'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { GithubSignIn } from '@/renderer/components/github-sign-in'
import { ReadinessStates } from '@/renderer/components/readiness-states'
import { SettingsRow } from '@/renderer/components/settings-section'
import { StatusPill } from '@/renderer/components/status-pill'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { connectionsDependencies } from '@/renderer/pages/settings/connections-model'
import {
  ACTS_AS_HELPER,
  ACTS_AS_ROW_LABEL,
  cardCheckError,
  checkedAgoLine,
  CLI_ROW_LABEL,
  GITHUB_API_NOTE,
  GITHUB_TITLE,
  NO_REPOSITORY_READ,
  RATE_LIMIT_ROW_LABEL,
  RATE_LIMITED_BANNER,
  RECHECK_LABEL,
  repoReadBanner,
  repoReadsLabel,
  TOKEN_SERVICE_ROW_LABEL,
  TOKEN_SERVICE_UNREACHABLE_HELPER,
} from '@/renderer/pages/settings/copy'
import { STEP_LABEL } from '@/renderer/lib/setup-copy'
import { formatAgoSince } from '@/renderer/lib/time'
import { QuerySection } from '@/renderer/pages/settings/query-section'
import { PORT_BOT_LOGIN } from '@/utils/github-app'
import type { useConnectionOverview } from '@/renderer/app/use-connection-overview'
import type { PillStatus } from '@/types/components'
import type { GhStatus } from '@/types/gh'

const TONE_PILL: Readonly<Record<'success' | 'attention' | 'danger' | 'idle', PillStatus>> = { success: 'success', attention: 'attention', danger: 'danger', idle: 'idle' }

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function CliVersion({ status }: { readonly status: GhStatus }) {
  if (status.kind === 'missing') return <StatusPill status="danger" label="Not installed" />
  if (status.kind === 'unknown') return <StatusPill status="idle" label="Couldn't check" />
  if (status.version === null) return <StatusPill status="success" label="Installed" />
  return <span className="font-mono text-small text-muted-foreground">gh {status.version}</span>
}

interface GhSectionProps {
  readonly overview: ReturnType<typeof useConnectionOverview>
}

export function GhSection({ overview }: GhSectionProps) {
  const { lines, snapshot, gh, tokenService, board, repos } = overview
  const refresh = useActionMutation('board.refresh')
  const github = lines.find((line) => line.key === 'github')
  const tokenServiceLine = lines.find((line) => line.key === 'token-service')
  const repositoryLines = lines.filter((line) => line.key.startsWith('repo:'))
  const dependencies = connectionsDependencies(board, repos)
  const retries = [() => refresh.perform({}), board.refetch, repos.refetch]

  let writer: string | null = null
  for (const repo of snapshot?.state.repositories ?? []) {
    if (repo.ok && repo.writer !== null) {
      writer = repo.writer
      break
    }
  }

  return (
    <>
      <SettingsRow label={STEP_LABEL['github-sign-in']}>
        <GithubSignIn />
      </SettingsRow>
      <QuerySection title={GITHUB_TITLE} query={gh} errorMessage={cardCheckError('gh')}>
      {(ghStatus) => {
        const failingRepo = repositoryLines.find((line) => line.tone === 'danger' || line.tone === 'attention')
        const banner =
          github?.tone === 'attention' ? (
            <ErrorBanner message={RATE_LIMITED_BANNER} action={{ label: RECHECK_LABEL, onClick: () => void refresh.perform({ source: 'github' }) }} className="mb-2" />
          ) : failingRepo !== undefined ? (
            <ErrorBanner message={repoReadBanner(failingRepo.label)} action={{ label: RECHECK_LABEL, onClick: () => void refresh.perform({ source: 'github' }) }} className="mb-2" />
          ) : null
        return (
          <>
            {banner}
            <SettingsRow label={ACTS_AS_ROW_LABEL} helper={ACTS_AS_HELPER}>
              <span className="font-mono text-small text-muted-foreground">{writer ?? PORT_BOT_LOGIN}</span>
            </SettingsRow>
            <SettingsRow label={TOKEN_SERVICE_ROW_LABEL} helper={tokenServiceLine?.tone === 'danger' ? TOKEN_SERVICE_UNREACHABLE_HELPER : undefined}>
              {tokenServiceLine !== undefined ? <StatusPill status={TONE_PILL[tokenServiceLine.tone]} label={sentenceCase(tokenServiceLine.state)} /> : null}
              <Button variant="ghost" size="small" disabled={tokenService.isFetching} onClick={() => void tokenService.refetch()}>
                {RECHECK_LABEL}
              </Button>
            </SettingsRow>
            <SettingsRow label={CLI_ROW_LABEL} helper={checkedAgoLine(formatAgoSince(ghStatus.checkedAt, new Date()))}>
              <CliVersion status={ghStatus} />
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
