// The Claude Code section: CLI version, sign-in, and what port has stored locally; the preflight is a query and the probe runs through useSetup.
import { Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { OlderModelBanner } from '@/renderer/components/older-model-banner'
import { useOlderModels } from '@/renderer/app/use-older-models'
import { SettingsRow } from '@/renderer/components/settings-section'
import { StatusPill } from '@/renderer/components/status-pill'
import { useIpcQuery } from '@/renderer/data/query'
import { formatAgoSince } from '@/renderer/lib/time'
import { runtimeDiagnosisModel } from '@/renderer/lib/runtime-model'
import {
  cardCheckError,
  checkedAgoLine,
  CLAUDE_CODE_SUBJECT,
  CLAUDE_CODE_TITLE,
  CLAUDE_NOT_READY_BANNER,
  CLI_ROW_LABEL,
  LOCAL_SESSIONS_LABEL,
  NOT_COUNTED,
  RECHECK_LABEL,
  SIGN_IN_ROW_LABEL,
  TESTING_LABEL,
  unreadableWorktrees,
  WORKTREES_LABEL,
} from '@/renderer/pages/settings/copy'
import { QuerySection } from '@/renderer/pages/settings/query-section'
import type { useSetup } from '@/renderer/actions/use-setup'

interface RuntimeSectionProps {
  readonly setup: ReturnType<typeof useSetup>
}

export function RuntimeSection({ setup }: RuntimeSectionProps) {
  const preflightQuery = useIpcQuery('runtime.preflight')
  const scan = useIpcQuery('history.scan')
  const worktrees = useIpcQuery('worktrees.count')
  const olderModels = useOlderModels()
  const readyRepo = setup.firstReady !== undefined ? { id: setup.firstReady.id, repo: setup.firstReady.config.repo } : null
  const sessionCount = scan.data?.ok === true ? String(scan.data.sessions.length) : NOT_COUNTED

  return (
    <QuerySection title={CLAUDE_CODE_TITLE} query={preflightQuery} errorMessage={cardCheckError(CLAUDE_CODE_SUBJECT)}>
      {(preflight) => {
        const model = runtimeDiagnosisModel(preflight, setup.probe, readyRepo, setup.probeError, setup.loading.repo)
        const checkedAt = setup.probe?.checkedAt ?? preflight.checkedAt
        const ready = preflight.diagnosis === 'verified' || preflight.diagnosis === 'unverified'
        const action =
          model.action === null ? null : model.action.disabledReason !== null ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0} className="inline-flex rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Button variant="outline" size="small" disabled tabIndex={-1}>
                    {model.action.label}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>{model.action.disabledReason}</TooltipContent>
            </Tooltip>
          ) : (
            <Button variant="outline" size="small" disabled={setup.pending.probe} onClick={() => void setup.testSignIn()}>
              {setup.pending.probe ? (
                <>
                  <Loader2 aria-hidden="true" className="animate-spin" />
                  {TESTING_LABEL}
                </>
              ) : (
                model.action.label
              )}
            </Button>
          )
        return (
          <>
            {!ready ? (
              <ErrorBanner message={CLAUDE_NOT_READY_BANNER} action={{ label: RECHECK_LABEL, onClick: () => void preflightQuery.refetch() }} className="mb-2" />
            ) : null}
            {ready && olderModels.length > 0 ? (
              <OlderModelBanner older={olderModels} action={{ label: RECHECK_LABEL, onClick: () => void preflightQuery.refetch() }} className="mb-2" />
            ) : null}
            <SettingsRow label={CLI_ROW_LABEL} helper={checkedAgoLine(formatAgoSince(checkedAt, new Date()))}>
              <span className="font-mono text-small text-muted-foreground">{model.versionLine ?? NOT_COUNTED}</span>
            </SettingsRow>
            <SettingsRow label={SIGN_IN_ROW_LABEL} helper={model.notes.length > 0 ? model.notes.join(' ') : undefined}>
              <StatusPill status={model.pillStatus} label={model.pillLabel} />
              {action}
            </SettingsRow>
            {model.probeErrorMessage !== null ? <ErrorBanner message={model.probeErrorMessage} className="mb-2" /> : null}
            <SettingsRow label={LOCAL_SESSIONS_LABEL}>
              <span className="text-body text-foreground">{sessionCount}</span>
            </SettingsRow>
            <SettingsRow label={WORKTREES_LABEL} helper={worktrees.data !== undefined && worktrees.data.unreadable.length > 0 ? unreadableWorktrees(worktrees.data.unreadable) : undefined}>
              <span className="text-body text-foreground">{worktrees.data !== undefined ? String(worktrees.data.count) : NOT_COUNTED}</span>
            </SettingsRow>
          </>
        )
      }}
    </QuerySection>
  )
}
